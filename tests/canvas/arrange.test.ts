import { expect, test } from "vitest";
import { overlaps, union, type Box } from "../../src/canvas/box.js";
import { stepOf } from "../../src/canvas/intent.js";
import { placeAll } from "../../src/canvas/placement.js";
import { applyOperations, type Diagram } from "../../src/core/index.js";
import { library } from "./library.js";

// Where the page puts what has no place in the file, at the interface of the placement.

const read = (fields: object): Diagram => JSON.parse(JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields }));
const system = (id: string, project?: string) => ({ id, type: "system", name: id, ...(project && { project }) });
const link = (from: string, to: string) => ({ id: `${from}-${to}`, from, to, protocol: "HTTP" });

/** An agent's overview of a project: three projects, and the services outside that they call. */
const overview = read({
  projects: ["shop", "stock", "site"].map((id) => ({ id: `p-${id}`, name: id })),
  elements: [
    system("app", "p-shop"),
    system("shop", "p-shop"),
    system("batch", "p-shop"),
    system("stock", "p-stock"),
    system("site", "p-site"),
    ...["mail", "maps", "payments", "carrier", "feeds"].map((id) => system(id)),
  ],
  relations: [
    link("app", "shop"), link("shop", "payments"), link("shop", "mail"), link("shop", "site"), link("batch", "maps"),
    link("batch", "mail"), link("stock", "carrier"), link("stock", "feeds"), link("stock", "mail"), link("stock", "site"),
  ],
});

const allOf = (diagram: Diagram) => {
  const { elements, shapes, frames } = placeAll(diagram);
  return new Map<string, Box>([...elements, ...shapes, ...frames]);
};
const cornersOf = (diagram: Diagram) => Object.fromEntries([...allOf(diagram)].map(([id, { x, y }]) => [id, { x, y }]));
/** What the drawing takes between the two panels of a window of 1600 by 900. */
const zoomOf = (diagram: Diagram) => {
  const { width, height } = [...allOf(diagram).values()].reduce(union);
  return Math.min(1, 892 / width, 650 / height);
};

test("a drawing without places opens in the shape of the window, big enough to read", () => {
  // As one strip of columns, they were at 30% and 17%.
  expect(zoomOf(overview)).toBeGreaterThan(0.55);
  expect(zoomOf(library())).toBeGreaterThan(0.33);
});

test("no box is over another one, and no frame is over what is not in its project", () => {
  for (const diagram of [overview, library()]) {
    const { elements, shapes, frames } = placeAll(diagram);
    const members = [...diagram.elements, ...(diagram.shapes ?? [])];
    const boxes = members.map(({ id, project }) => ({ id, project, box: (elements.get(id) ?? shapes.get(id))! }));
    const over = [
      ...boxes.flatMap((one, index) => boxes.slice(index + 1).filter(({ box }) => overlaps(box, one.box)).map(({ id }) => `${one.id} ${id}`)),
      ...[...frames].flatMap(([frame, area]) => [
        ...boxes.filter(({ project, box }) => project !== frame && overlaps(area, box)).map(({ id }) => `${frame} ${id}`),
        ...[...frames].filter(([other, box]) => other !== frame && overlaps(area, box)).map(([other]) => `${frame} ${other}`),
      ]),
    ];
    expect(over).toEqual([]);
  }
});

test("the same file always has the same places, whatever the line shape", () => {
  expect(cornersOf(read(overview))).toEqual(cornersOf(overview));
  expect(cornersOf(read({ ...overview, lineShape: "elbow" }))).toEqual(cornersOf(overview));
});

test("boxes without arrows are read in the order of the file", () => {
  const ids = ["one", "two", "three", "four", "five", "six"];
  const places = cornersOf(read({ elements: ids.map((id) => system(id)) }));
  const seen = ids.toSorted((a, b) => places[a]!.x - places[b]!.x || places[a]!.y - places[b]!.y);
  expect(seen).toEqual(ids);
});

test("what the author placed stays, and a new box goes beside what it is linked to", () => {
  const layout = { app: { x: 40, y: 900 }, shop: { x: 3000, y: 20 }, stock: { x: 40, y: 20 } };
  const diagram = read({ elements: ["app", "shop", "stock", "mail"].map((id) => system(id)), relations: [link("shop", "mail")], layout });
  const places = cornersOf(diagram);
  expect(places).toMatchObject(layout);
  expect(Math.abs(places.mail!.x - 3000)).toBeLessThan(600);
  expect(Math.abs(places.mail!.y - 20)).toBeLessThan(300);
});

test("a new box goes beside what a flow links to one of its items", () => {
  const added = { id: "new", type: "system", name: "new", items: [{ id: "new-item", type: "component", name: "part" }] };
  const places = cornersOf(
    read({
      elements: [system("near"), system("other"), added],
      shapes: [{ id: "step", shape: "rectangle", text: "step" }],
      flows: [{ id: "f", from: "step", to: "new-item" }],
      layout: { near: { x: 0, y: 0 }, other: { x: 0, y: 400 }, step: { x: 5000, y: 0 } },
    }),
  );
  expect(places.new!.x).toBeGreaterThan(3500);
});

/** A logic after an endpoint, with the flows as "a>b". Each step has its id as its text. */
const logicOf = (...flows: string[]) => {
  const pairs = flows.map((one) => one.split(">") as [string, string]);
  const steps = [...new Set(pairs.flat())].filter((id) => id !== "start");
  return {
    shapes: steps.map((id) => ({ id, shape: "rectangle", text: id })),
    flows: pairs.map(([from, to], index) => ({ id: `f${index}`, from, to })),
  };
};
const shop = { id: "shop", type: "system", name: "shop", items: [{ id: "start", type: "endpoint", name: "POST /orders" }] };

test("a logic reads down, beside its endpoint, with the first branch below and the other at its side", () => {
  const { elements, shapes } = placeAll(read({ elements: [shop], ...logicOf("start>check", "check>save", "check>refuse", "save>answer") }));
  const at = (id: string) => shapes.get(id)!;
  expect(at("check").x).toBeGreaterThan(elements.get("shop")!.x + elements.get("shop")!.width);
  expect(at("save").x).toBe(at("check").x);
  expect(at("answer").x).toBe(at("check").x);
  expect([at("check").y, at("save").y, at("answer").y]).toEqual([at("check").y, at("save").y, at("answer").y].toSorted((a, b) => a - b));
  expect(at("refuse").x).toBeGreaterThan(at("check").x + at("check").width);
  expect(at("refuse").y).toBe(at("check").y);
});

test("no step is above one that comes before it, also where the logic goes back to its start", () => {
  const forward = ["start>a", "a>b", "b>c", "b>x", "c>d", "x>y", "y>d", "d>e", "e>f", "e>g", "g>h", "f>i", "h>i"];
  const places = cornersOf(read({ elements: [shop], ...logicOf(...forward, "h>a", "i>b") }));
  const above = forward.slice(1).filter((flow) => {
    const [from, to] = flow.split(">") as [string, string];
    return places[to]!.y < places[from]!.y;
  });
  expect(above).toEqual([]);
  expect(Math.min(...["a", "b", "c", "d", "e", "f", "g", "h", "i", "x", "y"].map((id) => places[id]!.y))).toBe(places.a!.y);
});

test("a logic without places goes beside its endpoint, and what the author placed stays", () => {
  const layout = { shop: { x: 0, y: 0 }, stock: { x: 330, y: 0 }, mail: { x: 0, y: 400 } };
  const diagram = read({ elements: [shop, system("stock"), system("mail")], ...logicOf("start>a", "a>b", "a>c", "b>d"), layout });
  const { elements, shapes } = placeAll(diagram);
  expect(cornersOf(diagram)).toMatchObject(layout);
  const boxes = [...elements.values(), ...shapes.values()];
  expect(boxes.some((one, index) => boxes.slice(index + 1).some((other) => overlaps(one, other)))).toBe(false);
});

test("no step is in the frame of a project that is not its own", () => {
  const { shapes, flows } = logicOf("start>c", "c>d", "d>a", "a>b", "b>e", "e>f");
  const projectOf: Record<string, string> = { a: "store", b: "store", e: "office", f: "office" };
  const diagram = read({
    projects: [{ id: "store", name: "Store" }, { id: "office", name: "Office" }],
    elements: [{ ...shop, project: "store" }, system("stock"), system("mail")],
    shapes: shapes.map((shape) => ({ ...shape, project: projectOf[shape.id] })),
    flows,
  });
  const places = placeAll(diagram);
  const strangers = [...places.frames].flatMap(([project, frame]) =>
    [...places.elements, ...places.shapes].filter(([id, box]) => (id === "shop" ? "store" : projectOf[id]) !== project && overlaps(frame, box)).map(([id]) => `${id} in ${project}`),
  );
  expect(strangers).toEqual([]);
});

const after = (diagram: Diagram, intent: Parameters<typeof stepOf>[1]): Diagram => {
  const source = JSON.stringify(diagram);
  const done = applyOperations(source, stepOf(source, intent));
  if (!done.ok) throw new Error("The step was refused");
  return JSON.parse(done.source);
};

test("a box or an arrow that the author adds does not move what is on the page", () => {
  const before = cornersOf(overview);
  // The frame of the project grows around a new step, and the boxes stay.
  const { "p-shop": _, ...boxes } = before;
  expect(cornersOf(after(overview, [{ op: "connect", from: "feeds", to: "app" }]))).toMatchObject(before);
  expect(cornersOf(after(overview, [{ op: "add", element: { type: "system", name: "new one" } }]))).toMatchObject(before);
  expect(cornersOf(after(overview, [{ op: "addShape", shape: "rectangle", text: "check the card", from: "shop" }]))).toMatchObject(boxes);
  expect(cornersOf(after(overview, [{ op: "set", target: { kind: "element", id: "mail" }, field: "name", value: "a much longer name than before" }]))).toMatchObject(before);
});

test("arranging again takes the places of the author away, and nothing else", () => {
  const ids = [...overview.elements, ...overview.projects!].map(({ id }) => id);
  const layout = Object.fromEntries(ids.map((id, index) => [id, { x: index * 700, y: 0 }]));
  const spread = read({ ...overview, layout: { ...layout, mail: { x: 1, y: 2, fillColor: "#ffeecc" } } });
  const arranged = after(spread, { act: "arrange" });
  expect(cornersOf(arranged)).toEqual(cornersOf(overview));
  expect(arranged.layout!.mail).toMatchObject({ fillColor: "#ffeecc" });
  // Of one that the page arranged, there is nothing to change.
  expect(stepOf(JSON.stringify(overview), { act: "arrange" })).toEqual([]);
});
