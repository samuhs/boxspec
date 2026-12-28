import { expect, test } from "vitest";
import { arrowPath } from "../../src/canvas/arrow-path.js";
import { overlaps, type Box, type Point } from "../../src/canvas/box.js";
import { pictureOf, type PictureArrow } from "../../src/canvas/picture.js";
import { placeAll } from "../../src/canvas/placement.js";
import type { Move } from "../../src/canvas/intent.js";
import type { Diagram } from "../../src/core/index.js";
import { library } from "./library.js";

// How the arrows go from one box to another in each line shape, at the interface of the picture. The curves of
// always are tested in picture.test.ts.

const read = (fields: object): Diagram => JSON.parse(JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields }));
const system = (id: string, ...items: string[]) => ({
  id,
  type: "system",
  name: id,
  ...(items.length > 0 && { items: items.map((item) => ({ id: item, type: "component", name: item })) }),
});

const pathOf = (arrow: PictureArrow) => (arrow.type === "flow" ? arrow.path : arrowPath(arrow.from, arrow.to, arrow.route));
const pointsOf = (arrow: PictureArrow, count = 400) => Array.from({ length: count + 1 }, (_, index) => pathOf(arrow).pointAt(index / count));

/** All that is drawn, to compare: the functions of a path are never the same ones. */
const shown = (diagram: Diagram, move?: Move) => JSON.parse(JSON.stringify(pictureOf(diagram, move)));

/** Each arrow with the boxes that it passes over, but for the two that it links. */
function overBoxes(diagram: Diagram, move?: Move): string[] {
  const { arrows, boxes } = pictureOf(diagram, move);
  const holder = new Map(diagram.elements.flatMap((element) => [element.id, ...("items" in element ? (element.items ?? []) : []).map(({ id }) => id)].map((id) => [id, element.id])));
  const isOver = ({ x, y }: Point, box: Box) => overlaps({ x, y, width: 0.1, height: 0.1 }, { x: box.x + 1, y: box.y + 1, width: box.width - 2, height: box.height - 2 });
  return arrows.flatMap((arrow) => {
    const own = [arrow.from.id, arrow.to.id].map((id) => holder.get(id) ?? id);
    const points = pointsOf(arrow);
    const passed = boxes.filter(({ id, type, box }) => type !== "item" && !own.includes(id) && points.some((point) => isOver(point, box)));
    return passed.map(({ id }) => `${arrow.id} over ${id}`);
  });
}

/** The straight parts of an arrow. */
function partsOf(arrow: PictureArrow): [Point, Point][] {
  const points = arrow.type === "flow" ? arrow.path.points : arrow.route.kind === "line" ? arrow.route.points : undefined;
  return points?.slice(1).map((point, index) => [points[index]!, point]) ?? [];
}

/** How far two arrows run on top of each other, out of the reach of an end that both have. */
function together(one: PictureArrow, other: PictureArrow): number {
  const near = 40;
  const shared = [one.from, one.to].filter(({ id }) => [other.from.id, other.to.id].includes(id));
  let length = 0;
  for (const [a, b] of partsOf(one)) {
    for (const [c, d] of partsOf(other)) {
      for (const [along, across] of [["x", "y"], ["y", "x"]] as const) {
        if (Math.abs(a[across] - b[across]) > 0.1 || Math.abs(c[across] - d[across]) > 0.1 || Math.abs(a[across] - c[across]) > 4) continue;
        const from = Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
        const to = Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along]));
        for (let at = from; at < to; at++) {
          const point = along === "x" ? { x: at, y: a.y } : { x: a.x, y: at };
          if (shared.every((end) => Math.hypot(end.x - point.x, end.y - point.y) > near)) length++;
        }
      }
    }
  }
  return length;
}

const three = {
  elements: ["a", "between", "b"].map((id) => system(id)),
  relations: [{ id: "r", from: "a", to: "b" }],
  layout: { a: { x: 0, y: 0 }, between: { x: 450, y: 0 }, b: { x: 900, y: 0 } },
};

test("an elbow arrow goes around a box in horizontal and vertical stretches", () => {
  const diagram = read({ ...three, lineShape: "elbow" });
  const [arrow] = pictureOf(diagram).arrows;
  const parts = partsOf(arrow!);
  expect(parts.length).toBeGreaterThan(2);
  for (const [from, to] of parts) expect([from.x === to.x, from.y === to.y].filter(Boolean)).toHaveLength(1);
  expect(overBoxes(diagram)).toEqual([]);
  expect([arrow!.from.side, arrow!.to.side]).toEqual(["right", "left"]);
});

test("between two boxes side by side, an elbow arrow is one line, without a step", () => {
  const [arrow] = pictureOf(read({ ...three, elements: [system("a"), system("b")], lineShape: "elbow" })).arrows;
  expect(partsOf(arrow!)).toEqual([[{ x: 250, y: 26 }, { x: 900, y: 26 }]]);
});

test("a straight arrow is one line from end to end, also over a box", () => {
  const layout = { ...three.layout, b: { x: 900, y: 300 } };
  const diagram = read({ ...three, layout, lineShape: "straight" });
  const [arrow] = pictureOf(diagram).arrows;
  expect(partsOf(arrow!)).toEqual([[{ x: 250, y: 26 }, { x: 900, y: 326 }]]);
  expect(pathOf(arrow!).pointAt(0.5)).toEqual({ x: 575, y: 176 });
  expect(overBoxes(read({ ...three, lineShape: "straight" }))).toEqual(["r over between"]);
});

test("straight arrows between stacked boxes do not run along their sides", () => {
  const layout = { a: { x: 0, y: 0 }, b: { x: 40, y: 400 } };
  const [arrow] = pictureOf(read({ ...three, elements: [system("a"), system("b")], layout, lineShape: "straight" })).arrows;
  expect([arrow!.from.side, arrow!.to.side]).toEqual(["bottom", "top"]);
});

test("the shape of an arrow prevails over the one of the drawing, and without any it is the curve of always", () => {
  const relations = [{ id: "r", from: "a", to: "b" }, { id: "own", from: "a", to: "between" }];
  const kinds = (fields: object) => pictureOf(read({ ...three, relations, ...fields })).arrows.map((arrow) => partsOf(arrow).length);
  const layout = { ...three.layout, own: { lineShape: "curved" } };
  expect(kinds({})).toEqual([0, 0]);
  expect(kinds({ lineShape: "curved" })).toEqual([0, 0]);
  expect(kinds({ lineShape: "straight", layout })).toEqual([1, 0]);
  expect(kinds({ layout: { ...three.layout, own: { lineShape: "straight" } } })).toEqual([0, 1]);
  expect(shown(library({ lineShape: "curved" }))).toEqual(shown(library()));
});

test("in a drawing as big as a real project, elbow arrows pass over no box and do not run on top of each other", () => {
  const diagram = library({ lineShape: "elbow" });
  expect(overBoxes(library()).length).toBeGreaterThan(5);
  expect(overBoxes(diagram)).toEqual([]);
  const { arrows } = pictureOf(diagram);
  expect(arrows.filter((arrow) => arrow.type === "flow" || !arrow.isInside).every((arrow) => partsOf(arrow).length > 0)).toBe(true);
  const pairs = arrows.flatMap((one, index) => arrows.slice(index + 1).map((other) => [`${one.id} and ${other.id}`, together(one, other)] as const));
  expect(pairs.filter(([, length]) => length > 0)).toEqual([]);
});

test("without a way around, an elbow arrow is still drawn from one box to the other", () => {
  // The end is under a box that covers it on all sides.
  const layout = { a: { x: 0, y: 0 }, between: { x: 380, y: -40 }, b: { x: 400, y: 0 } };
  const [arrow] = pictureOf(read({ ...three, layout, lineShape: "elbow" })).arrows;
  const points = partsOf(arrow!).flat();
  expect(points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
  expect([points[0]!.x, points.at(-1)!.x]).toEqual([250, 400]);
});

test.each(["elbow", "straight"])("%s arrows with the same two ends part, in both directions", (lineShape) => {
  const relations = [["a", "b"], ["b", "a"], ["a", "b"]].map(([from, to], index) => ({ id: `${index}`, from, to }));
  const shapes = ["c", "d"].map((id) => ({ id, shape: "circle", text: "x" }));
  const flows = [["c", "d"], ["d", "c"]].map(([from, to], index) => ({ id: `f${index}`, from, to }));
  const layout = { a: { x: 0, y: 0 }, b: { x: 700, y: 200 }, c: { x: 0, y: 500 }, d: { x: 500, y: 700 } };
  const { arrows } = pictureOf(read({ elements: [system("a"), system("b")], relations, shapes, flows, layout, lineShape }));
  const middles = arrows.map((arrow) => pathOf(arrow).pointAt(0.5));
  for (const [index, one] of middles.entries()) {
    for (const other of middles.slice(index + 1)) expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(6);
  }
});

test("a straight arrow that goes past a step is not on top of the ones that stop there", () => {
  const shapes = ["one", "two", "three"].map((id) => ({ id, shape: "rectangle", text: "x" }));
  const flows = [["one", "two"], ["two", "three"], ["one", "three"]].map(([from, to]) => ({ id: `${from} ${to}`, from, to }));
  const layout = { one: { x: 0, y: 0 }, two: { x: 0, y: 100 }, three: { x: 0, y: 200 } };
  const [first, second, past] = pictureOf(read({ shapes, flows, layout, lineShape: "straight" })).arrows;
  expect([first!.from.x, second!.from.x]).toEqual([60, 60]);
  expect([together(first!, past!), together(second!, past!)]).toEqual([0, 0]);
  expect(Math.abs(past!.from.x - 60)).toBeGreaterThan(8);
});

test.each(["elbow", "straight"])("a relation inside a system stays beside its items when the drawing is %s", (lineShape) => {
  const diagram = { elements: [system("a", "one", "two")], relations: [{ id: "r", from: "one", to: "two" }], layout: { a: { x: 0, y: 0 } } };
  expect(pictureOf(read({ ...diagram, lineShape })).arrows).toEqual(pictureOf(read(diagram)).arrows);
});

test("a flow from a shape to itself goes out and back in elbow, and stays a curve in a straight drawing", () => {
  const diagram = { shapes: [{ id: "s", shape: "rectangle", text: "x" }], flows: [{ id: "f", from: "s", to: "s" }], layout: { s: { x: 0, y: 0 } } };
  const [arrow] = pictureOf(read({ ...diagram, lineShape: "elbow" })).arrows;
  expect(arrow!.from.side).not.toBe(arrow!.to.side);
  expect(pointsOf(arrow!).some(({ x, y }) => x < -10 || y < -10 || x > 130 || y > 58)).toBe(true);
  expect(shown(read({ ...diagram, lineShape: "straight" }))).toEqual(shown(read(diagram)));
});

test("the text of an elbow arrow covers no box", () => {
  const { arrows, boxes } = pictureOf(library({ lineShape: "elbow" }));
  const covered = arrows.filter(({ text }) => text).flatMap((arrow) => {
    const { x, y } = pathOf(arrow).pointAt(arrow.textAt);
    const width = arrow.text.length * 7 + 12;
    const own = { x: x - width / 2, y: y - 9, width, height: 18 };
    return boxes.filter(({ type, box }) => type !== "item" && overlaps(own, box)).map(({ id }) => `${arrow.text} of ${arrow.id} over ${id}`);
  });
  expect(covered).toEqual([]);
});

test("the text of an elbow arrow does not cover another line that crosses it, if there is another place", () => {
  const diagram = read({
    lineShape: "elbow",
    elements: [system("a"), system("b")],
    relations: [{ id: "r", from: "a", to: "b", protocol: "HTTP" }],
    shapes: ["top", "low"].map((id) => ({ id, shape: "rectangle", text: "x" })),
    flows: [{ id: "f", from: "top", to: "low" }],
    layout: { a: { x: 0, y: 300 }, b: { x: 750, y: 300 }, top: { x: 440, y: 0 }, low: { x: 440, y: 604 } },
  });
  const [relation, flow] = pictureOf(diagram).arrows;
  const crossing = partsOf(flow!)[0]![0].x;
  expect(crossing).toBe(500);
  expect(Math.abs(pathOf(relation!).pointAt(relation!.textAt).x - crossing)).toBeGreaterThan(20);
  expect(relation!.textAt).toBeGreaterThan(0.3);
});

test("a change in one place does not move the elbow arrows that are far from it", () => {
  const far = ["c", "d"].map((id) => system(id));
  const base = { ...three, lineShape: "elbow", elements: [...three.elements, ...far] };
  const layout = { ...three.layout, c: { x: 0, y: 900 }, d: { x: 600, y: 1200 } };
  const [before] = pictureOf(read({ ...base, layout })).arrows;
  const [after] = pictureOf(read({ ...base, layout, relations: [...three.relations, { id: "new", from: "c", to: "d" }] })).arrows;
  expect(after).toEqual(before);
});

test("with a box in the hand, elbow arrows follow it and go around it, and are as always when it is left", () => {
  const diagram = library({ lineShape: "elbow" });
  const { x, y } = placeAll(diagram).elements.get("catalog-api")!;
  for (const step of [40, 160, 420]) {
    const move = { id: "catalog-api", position: { x: x + step, y: y + step / 2 } };
    const covered = pictureOf(diagram, move).boxes.some((one, _, all) => one.type !== "item" && one.id !== move.id && overlaps(one.box, all.find(({ id }) => id === move.id)!.box));
    if (!covered) expect(overBoxes(diagram, move)).toEqual([]);
    for (const arrow of pictureOf(diagram, move).arrows) expect(pointsOf(arrow, 1).every((point) => Number.isFinite(point.x))).toBe(true);
  }
  expect(shown(diagram, { id: "catalog-api", position: { x, y } })).toEqual(shown(diagram));
});
