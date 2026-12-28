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
