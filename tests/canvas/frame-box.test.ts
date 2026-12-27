import { expect, test } from "vitest";
import {
  around,
  frameAt,
  heldBy,
  holds,
  LEAST_FRAME,
  NEW_FRAME,
  placeFrames,
  savedFrame,
} from "../../src/canvas/frame-box.js";
import type { Diagram } from "../../src/core/index.js";

// The rules of a project frame, at the interface of their module. Who enters a frame when the author moves
// something is tested at the interface of the intent, and what the mouse does is tested in a browser.

const read = (fields: object): Diagram => JSON.parse(JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields }));
const box = (x: number, y: number, width = 250, height = 66) => ({ x, y, width, height });

test("a frame goes around its boxes, with room for the name and the tags", () => {
  expect(around([])).toBeUndefined();
  expect(around([box(0, 0)])).toEqual({ x: -24, y: -52, width: 298, height: 152 });
});

test("a box is in a frame when its middle is, and not when only an edge is", () => {
  const frame = box(0, 0, 400, 300);
  expect(holds(frame, box(50, 100))).toBe(true);
  expect(holds(frame, box(0, 270))).toBe(false);
});

test("where frames overlap, a point stays in its own project, or goes to the smallest one", () => {
  const frames = new Map([
    ["small", box(0, 0, 400, 300)],
    ["big", box(300, 0, 600, 300)],
  ]);
  expect(frameAt(frames, { x: 350, y: 100 })).toBe("small");
  expect(frameAt(frames, { x: 350, y: 100 }, "big")).toBe("big");
  expect(frameAt(frames, { x: 50, y: 100 }, "big")).toBe("small");
  expect(frameAt(frames, { x: 900, y: 100 })).toBeUndefined();
});

test("a frame takes what it covers once it has grown around the first boxes", () => {
  const frame = box(0, 0, 500, 400);
  const held = heldBy(frame, [
    ["wide", box(340, 60)],
    ["far", box(480, 160)],
  ]);
  expect([...held].sort()).toEqual(["far", "wide"]);
});

test.each([
  [{ width: 700, height: 500 }, { width: 700, height: 500 }],
  [{}, { width: NEW_FRAME.width, height: NEW_FRAME.height }],
  [{ width: 1, height: -9 }, { width: LEAST_FRAME.width, height: LEAST_FRAME.height }],
])("a saved frame with the size %j is read as %j", (saved, drawn) => {
  const diagram = read({ projects: [{ id: "loja", name: "Loja" }], layout: { loja: { x: 5, y: 6, ...saved } } });
  expect(savedFrame(diagram, "loja")).toEqual({ x: 5, y: 6, ...drawn });
});

test("a saved frame grows around what is in it, and an empty one with no place goes below everything", () => {
  const diagram = read({
    projects: [
      { id: "loja", name: "Loja" },
      { id: "empty", name: "Empty" },
    ],
    elements: [{ id: "shop", type: "system", name: "shop", project: "loja" }],
    layout: { loja: { x: 0, y: 0, width: 300, height: 200 }, shop: { x: 0, y: 600 } },
  });
  const frames = placeFrames(diagram, new Map([["shop", box(0, 600)]]));
  expect(frames.get("loja")).toEqual({ x: -24, y: 0, width: 324, height: 700 });
  expect(frames.get("empty")).toMatchObject({ width: NEW_FRAME.width, height: NEW_FRAME.height });
  expect(frames.get("empty")!.y).toBeGreaterThan(700);
});
