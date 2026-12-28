import { expect, test } from "vitest";
import {
  layoutOf,
  layoutOfCriterion,
  linkPortOf,
  placesOfShapes,
  portsOf,
  savedPlacesOf,
} from "../../src/canvas/generic-shape.js";
import { roomFor } from "../../src/canvas/frame-box.js";
import { placeAll, shownEnd, touchOf } from "../../src/canvas/placement.js";
import { endId, endsIn, type Diagram, type GenericShape } from "../../src/core/index.js";

// The rules of a generic shape, at the interface of their module. How a shape looks and what the mouse does
// is tested in a browser, in the other files of this folder.

const read = (fields: object): Diagram => JSON.parse(JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields }));
const shape = (id: string, form: GenericShape["shape"], text: string, project?: string): GenericShape => ({
  id,
  shape: form,
  text,
  ...(project && { project }),
});

test("a rectangle grows with its text, and never below the least size", () => {
  const small = layoutOf(shape("a", "rectangle", "x"));
  expect(small).toMatchObject({ width: 120, height: 48, lines: ["x"], isInLines: false });
  const longer = layoutOf(shape("b", "rectangle", "validate the stock of each item"));
  expect(longer.width).toBeGreaterThan(small.width);
  expect(longer.lines.join(" ")).toBe("validate the stock of each item");
});

test("a circle is as wide as it is high, and a triangle keeps its least size", () => {
  const circle = layoutOf(shape("c", "circle", "start"));
  expect(circle.width).toBe(circle.height);
  expect(circle.width).toBeGreaterThanOrEqual(84);
  expect(layoutOf(shape("t", "triangle", "x"))).toMatchObject({ width: 120, height: 96 });
});

test("the author can break the lines, and then they stay as they were written", () => {
  const layout = layoutOf(shape("a", "rectangle", "one\ntwo"));
  expect(layout).toMatchObject({ lines: ["one", "two"], isInLines: true });
});

test("a word that is longer than a line goes on in the next ones", () => {
  const layout = layoutOf(shape("a", "rectangle", "a".repeat(80)));
  expect(layout.lines.length).toBeGreaterThan(1);
  expect(layout.lines.join("")).toBe("a".repeat(80));
});

test("a decision criterion is a diamond with its label and at most two lines of the rule", () => {
  const empty = layoutOfCriterion(undefined);
  expect(empty.lines).toEqual(["Decision criterion"]);
  const long = layoutOfCriterion("one two three four five six seven eight nine ten eleven twelve");
  expect(long.lines[0]).toBe("Decision criterion");
  expect(long.lines.length).toBeLessThanOrEqual(3);
  expect(long.width).toBeGreaterThanOrEqual(120);
});

test("the ports of a triangle sit on the slanted sides, and the link leaves from the right", () => {
  const size = { width: 120, height: 96 };
  expect(portsOf("rectangle", size)).toEqual([
    { side: "bottom", x: 60, y: 96 },
    { side: "right", x: 120, y: 48 },
    { side: "left", x: 0, y: 48 },
    { side: "top", x: 60, y: 0 },
  ]);
  expect(portsOf("triangle", size)).toEqual([
    { side: "bottom", x: 60, y: 96 },
    { side: "right", x: 90, y: 48 },
    { side: "left", x: 30, y: 48 },
    { side: "top", x: 60, y: 0 },
  ]);
  expect(linkPortOf("triangle", size)).toEqual({ side: "right", x: 90, y: 48 });
});

test("a shape with a saved place keeps it, with the size of its text", () => {
  const diagram = read({
    shapes: [shape("step", "circle", "x")],
    layout: { step: { x: 40, y: 50 } },
  });
  const { width, height } = layoutOf(diagram.shapes![0]!);
  expect(savedPlacesOf(diagram).get("step")).toEqual({ x: 40, y: 50, width, height });
});

/** The anchors that placement gives, so that a shape can sit beside an element. */
function placed(diagram: Diagram) {
  const { elements } = placeAll(diagram);
  const anchors = new Map(
    endsIn(diagram).map((end) => {
      const box = elements.get(end.element.id)!;
      const { y, middle } = touchOf(shownEnd(diagram, end), box);
      return [endId(end), { box, middle: y + middle }];
    }),
  );
  const saved = savedPlacesOf(diagram);
  return placesOfShapes(diagram, saved, anchors, roomFor(diagram, new Map([...elements, ...saved])));
}

test("a shape that follows an element sits beside it, and one after another sits below", () => {
  const diagram = read({
    elements: [{ id: "api", type: "system", name: "api" }],
    shapes: [shape("one", "rectangle", "one"), shape("two", "rectangle", "two")],
    flows: [
      { id: "a", from: "api", to: "one" },
      { id: "b", from: "one", to: "two" },
    ],
    layout: { api: { x: 0, y: 0 } },
  });
  const places = placed(diagram);
  const one = places.get("one")!;
  const two = places.get("two")!;
  expect(one.x).toBeGreaterThan(250);
  expect(two.y).toBeGreaterThan(one.y + one.height);
  expect(placeAll(diagram).shapes).toEqual(places);
});

test("a shape with no flow and no place goes below everything, and a saved one does not move", () => {
  const diagram = read({
    elements: [{ id: "api", type: "system", name: "api" }],
    shapes: [shape("kept", "rectangle", "kept"), shape("loose", "circle", "loose")],
    layout: { api: { x: 0, y: 0 }, kept: { x: 10, y: 10 } },
  });
  const places = placed(diagram);
  expect(places.get("kept")).toMatchObject({ x: 10, y: 10 });
  expect(places.get("loose")!.y).toBeGreaterThan(66);
});
