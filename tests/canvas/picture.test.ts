import { expect, test } from "vitest";
import { arrowPath } from "../../src/canvas/arrow-path.js";
import { overlaps, type Box } from "../../src/canvas/box.js";
import { pictureOf, type PictureArrow } from "../../src/canvas/picture.js";
import type { Diagram } from "../../src/core/index.js";

// What is drawn and where, at the interface of its module. How it looks and what the mouse does is tested in a
// browser, in the other files of this folder.

const read = (fields: object): Diagram => JSON.parse(JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields }));

/** Every system here is 250 wide. Its heading is 66 high, and its items, 222 by 48, start at 14, 66 and are 8 apart. */
const system = (id: string, ...items: string[]) => ({
  id,
  type: "system",
  name: id,
  ...(items.length > 0 && { items: items.map((item) => ({ id: item, type: "component", name: item })) }),
});

/** The two ends of each arrow, by its id. */
const touchedIn = (diagram: Diagram) =>
  Object.fromEntries(pictureOf(diagram).arrows.map(({ id, from, to }) => [id, [from, to].map((end) => [end.id, end.side, end.x, end.y])]));

test("an arrow touches the middle of an item, or the heading of a system, below where others arrive", () => {
  const diagram = read({
    elements: [system("a", "one", "two"), system("b")],
    relations: [{ id: "item", from: "two", to: "b" }, { id: "back", from: "b", to: "a" }],
    layout: { a: { x: 0, y: 0 }, b: { x: 600, y: 0 } },
  });
  expect(touchedIn(diagram)).toEqual({
    item: [["two", "right", 236, 152], ["b", "left", 600, 20]],
    back: [["b", "left", 600, 32], ["a", "right", 250, 20]],
  });
});

test("an arrow of an item of a collapsed system touches the system, and is still named after the item", () => {
  const diagram = read({
    elements: [system("a", "one", "two"), system("b")],
    shapes: [{ id: "step", shape: "rectangle", text: "x" }],
    relations: [{ id: "item", from: "two", to: "b" }, { id: "hidden", from: "one", to: "two" }],
    flows: [{ id: "flow", from: "step", to: "two" }],
    layout: { a: { x: 0, y: 0, collapsed: true }, b: { x: 600, y: 0 }, step: { x: -400, y: 0 } },
  });
  const { arrows, boxes } = pictureOf(diagram);
  expect(touchedIn(diagram)).toEqual({
    item: [["a", "right", 250, 32], ["b", "left", 600, 20]],
    flow: [["step", "right", -280, 24], ["a", "left", 0, 20]],
  });
  expect(arrows.map(({ spokenName }) => spokenName)).toEqual(["Relation from a two to b", "Flow from x to a two"]);
  expect(boxes.map(({ id }) => id)).toEqual(["a", "b", "step"]);
});

/** From a circle in the middle of the drawing, 84 wide, to a shape around it. A triangle is 120 by 96. */
test.each([
  ["below, at the top of a triangle", { x: -18, y: 300 }, [["c", "bottom", 42, 84], ["t", "top", 42, 300]]],
  ["on the right, at the slanted side", { x: 400, y: -6 }, [["c", "right", 84, 42], ["t", "left", 430, 42]]],
  ["on the left, at the other one", { x: -400, y: -6 }, [["c", "left", 0, 42], ["t", "right", -310, 42]]],
])("a flow goes to a shape %s", (_, place, ends) => {
  const shapes = [{ id: "c", shape: "circle", text: "x" }, { id: "t", shape: "triangle", text: "x" }];
  const diagram = read({ shapes, flows: [{ id: "f", from: "c", to: "t" }], layout: { c: { x: 0, y: 0 }, t: place } });
  expect(touchedIn(diagram).f).toEqual(ends);
});

const pathOf = (arrow: PictureArrow) => (arrow.type === "flow" ? arrow.path : arrowPath(arrow.from, arrow.to, arrow.route));
const rounded = ({ x, y }: { x: number; y: number }) => ({ x: Math.round(x), y: Math.round(y) });

test.each([
  ["straight across to the right", { x: 600, y: 0 }, "right", "left", { x: 425, y: 26 }],
  ["straight across to the left", { x: -600, y: 0 }, "left", "right", { x: -175, y: 26 }],
  ["round the right side of a box below", { x: 40, y: 400 }, "right", "right", { x: 314, y: 226 }],
])("a relation goes %s", (_, place, from, to, middle) => {
  const elements = [system("a"), system("b")];
  const [arrow] = pictureOf(read({ elements, relations: [{ id: "r", from: "a", to: "b" }], layout: { a: { x: 0, y: 0 }, b: place } })).arrows;
  expect([arrow!.from.side, arrow!.to.side, rounded(pathOf(arrow!).pointAt(0.5))]).toEqual([from, to, middle]);
});

test("a relation goes around a box that is in its way", () => {
  const [a, b, between] = ["a", "b", "between"].map((id) => system(id));
  const layout = { a: { x: 0, y: 0 }, between: { x: 450, y: 0 }, b: { x: 900, y: 0 } };
  const { arrows, boxes } = pictureOf(read({ elements: [a, between, b], relations: [{ id: "r", from: "a", to: "b" }], layout }));
  const { box } = boxes.find(({ id }) => id === "between")!;
  const points = [0.3, 0.4, 0.5, 0.6, 0.7].map((progress) => ({ ...pathOf(arrows[0]!).pointAt(progress), width: 1, height: 1 }));
  expect(points.filter((point) => overlaps(point, box))).toEqual([]);
});

test("relations inside a system turn back beside its items, each in its own lane", () => {
  const relations = [{ id: "short", from: "one", to: "two" }, { id: "long", from: "one", to: "three" }];
  const { arrows, boxes } = pictureOf(read({ elements: [system("a", "one", "two", "three")], relations, layout: { a: { x: 0, y: 0 } } }));
  // The items end at 236, and the system is as wide as the lanes need.
  expect(arrows.map((arrow) => pathOf(arrow).pointAt(0.5).x)).toEqual([250, 259]);
  expect(boxes[0]!.box.width).toBe(273);
});

test.each([
  ["relations, in both directions", { relations: [["a", "b"], ["b", "a"], ["a", "b"]] }, [2, 26, 50]],
  ["flows", { flows: [["a", "step"], ["a", "step"], ["a", "step"]] }, [-24, 28, 80]],
])("%s with the same two ends part", (_, arrows, heights) => {
  const listed = Object.entries(arrows).map(([field, ends]) => [field, ends.map(([from, to], index) => ({ id: `${index}`, from, to }))]);
  const diagram = read({
    elements: [system("a"), system("b")],
    shapes: [{ id: "step", shape: "rectangle", text: "x" }],
    ...Object.fromEntries(listed),
    layout: { a: { x: 0, y: 0 }, b: { x: 600, y: 0 }, step: { x: 600, y: 0 } },
  });
  // Where a curve bends, it is at three quarters of what pulls it: 32 for each relation, and 70 for each flow.
  const middles = pictureOf(diagram).arrows.map((arrow) => Math.round(pathOf(arrow).pointAt(0.5).y));
  expect(middles.sort((one, other) => one - other)).toEqual(heights);
});

/** About what a text takes on the screen. */
const textBox = (arrow: PictureArrow): Box => {
  const { x, y } = pathOf(arrow).pointAt(arrow.textAt);
  const width = arrow.text.length * 7 + 12;
  return { x: x - width / 2, y: y - 9, width, height: 18 };
};

/** Two systems with a relation from left to right, and two shapes with a flow that crosses it in the middle. */
const crossing = {
  elements: [system("a"), system("b")],
  shapes: [{ id: "top", shape: "rectangle", text: "x" }, { id: "low", shape: "rectangle", text: "x" }],
  layout: { a: { x: 0, y: 300 }, b: { x: 750, y: 300 }, top: { x: 440, y: 0 }, low: { x: 440, y: 604 } },
};
const relation = { id: "r", from: "a", to: "b", protocol: "HTTP", sync: true };
const flow = { id: "f", from: "top", to: "low", label: "when paid" };

const at = (id: string, place: object, fields = {}) => ({
  shapes: [...crossing.shapes, { id, shape: "rectangle", text: "x", ...fields }],
  layout: { ...crossing.layout, [id]: place },
});
const projects = [{ id: "p", name: "Loja" }];

test.each<[string, object, boolean]>([
  ["nothing", {}, true],
  ["the text of a relation", { relations: [relation] }, false],
  ["a box beside the arrow", at("near", { x: 370, y: 302 }), false],
  ["the name of a project", { projects, layout: { ...crossing.layout, p: { x: 440, y: 300, width: 180, height: 110 } } }, false],
  ["what is below a box in a project", { projects, ...at("near", { x: 510, y: 252 }, { project: "p" }) }, false],
])("the text of a flow is in the middle unless it covers something: %s", (_, fields, isInMiddle) => {
  const { arrows } = pictureOf(read({ ...crossing, ...fields, flows: [flow] }));
  const [text, textAt] = [arrows.at(-1)!.text, arrows.at(-1)!.textAt];
  expect([text, textAt === 0.5]).toEqual(["when paid", isInMiddle]);
  // The relation comes first, and does not know of the flow.
  if (arrows.length > 1) expect(arrows[0]).toMatchObject({ text: "HTTP, sync", textAt: 0.5 });
});

test("no text covers another one, a box, or the name of a project", () => {
  const relations = ["1", "2", "3"].map((id) => ({ ...relation, id }));
  const flows = ["4", "5", "6"].map((id) => ({ ...flow, id }));
  // The name of the frame is on the way of the flows.
  const layout = { ...crossing.layout, p: { x: 440, y: 180, width: 180, height: 110 } };
  const { arrows, boxes } = pictureOf(read({ ...crossing, projects, relations, flows, layout }));
  const name = { x: 440, y: 180, width: 96, height: 40 };
  const texts = arrows.map(textBox);
  const covered = texts.flatMap((text, index) => [...texts.slice(index + 1), ...boxes.map(({ box }) => box), name].filter((other) => overlaps(text, other)));
  expect([texts.length, covered]).toEqual([6, []]);
});

test("the text of a flow is cut where it gets too long, and is kept whole", () => {
  const label = `${"a".repeat(35)}👩 and more`;
  const [arrow] = pictureOf(read({ ...crossing, flows: [{ ...flow, label }] })).arrows;
  expect(arrow).toMatchObject({ text: `${"a".repeat(35)}👩…`, label, spokenName: `Flow from x to x, ${label}` });
});

test("a flow leaves a shape and arrives at it on different sides, also when it goes back to the same one", () => {
  const flows = [flow, { id: "back", from: "low", to: "top" }];
  const [there, back] = pictureOf(read({ ...crossing, flows })).arrows;
  expect(there).toMatchObject({ from: { id: "top", side: "bottom" }, to: { id: "low", side: "top" } });
  expect(back!.from.side).not.toBe("top");
  expect(back!.to.side).not.toBe("bottom");

  const [loop] = pictureOf(read({ ...crossing, flows: [{ id: "loop", from: "top", to: "top" }] })).arrows;
  expect(loop!.from.side).not.toBe(loop!.to.side);
});

test("a relation knows the fill that it passes over", () => {
  const elements = [system("a", "one"), system("b", "two"), { id: "db", type: "database", name: "db" }];
  const relations = [{ id: "over", from: "one", to: "two" }, { id: "beside", from: "one", to: "db" }];
  const layout = { b: { fillColor: "#17305a" }, db: { fillColor: "#faecc0" } };
  const { arrows } = pictureOf(read({ elements, relations, layout }));
  expect(arrows).toMatchObject([{ fill: "#17305a" }, { fill: undefined }]);
});

/** A frame from 0 to 500, with "box" in it or out of it. */
const tagged = (box: object, place: object) =>
  read({
    projects,
    elements: [{ ...system("box"), ...box }],
    layout: { p: { x: 0, y: 0, width: 500, height: 400, fillColor: "#dde8fc", lineColor: "#487cd4" }, box: place },
  });
const inLoja = { text: "Loja", color: "#487cd4", isOutside: false };
const outside = { text: "no project", isOutside: true };

test.each([
  ["in a project", { project: "p" }, { x: 50, y: 80 }, undefined, inLoja, ", project Loja"],
  ["over a frame, in no project", {}, { x: 50, y: 80 }, undefined, outside, ", in no project"],
  ["out of all frames", {}, { x: 900, y: 0 }, undefined, undefined, ""],
  ["in the hand, over a frame", {}, { x: 900, y: 0 }, { x: 50, y: 80 }, inLoja, ", project Loja"],
  ["in the hand, out of its frame", { project: "p" }, { x: 50, y: 80 }, { x: 900, y: 0 }, undefined, ""],
])("a box %s says so", (_, box, place, hand, tag, words) => {
  const { boxes, frames, joined } = pictureOf(tagged(box, place), hand && { id: "box", position: hand });
  expect(boxes[0]).toMatchObject({ spokenName: `System box, build${words}`, data: { tag }, box: hand ?? place });
  expect(frames[0]!.spokenName).toBe(`Project Loja, ${tag === inLoja ? "1 box" : "empty"}`);
  expect(joined).toBe(hand && tag ? "p" : undefined);
});

test("everything has a name to be spoken, and each system comes before its items", () => {
  const elements = [
    { ...system("shop"), kind: "api", status: "change", items: [
      { id: "job", type: "component", name: "Job", kind: "worker" },
      { id: "get", type: "endpoint", name: "GET /a", status: "existing" },
    ] },
    { id: "jobs", type: "queue", name: "jobs" },
    { ...system("closed", "hidden"), status: "existing" },
  ];
  const diagram = read({ elements, shapes: [{ id: "step", shape: "diamond", text: " is it\n  paid? " }], layout: { closed: { collapsed: true } } });
  expect(pictureOf(diagram).boxes.map(({ spokenName, role }) => [spokenName, role])).toEqual([
    ["System shop, change", "api system"],
    ["Component Job of shop, change", "worker component"],
    ["Endpoint GET /a of shop, existing", "endpoint"],
    ["Shared queue jobs, build", "shared queue"],
    ["System closed, existing, collapsed", "system"],
    ["Diamond is it paid?", "diamond"],
  ]);
});

test("arrows follow the box in the hand", () => {
  const diagram = read({ ...crossing, relations: [relation] });
  const { from, to } = pictureOf(diagram, { id: "b", position: { x: -600, y: 100 } }).arrows[0]!;
  expect([from, to]).toMatchObject([{ side: "left", x: 0, y: 332 }, { side: "right", x: -350, y: 120 }]);
});
