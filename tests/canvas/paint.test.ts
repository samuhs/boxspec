import { expect, test } from "vitest";
import {
  anyFill,
  boxPaint,
  copyingStyle,
  DEFAULT_STYLE,
  inkOn,
  lookOfBox,
  PALE,
  previewing,
  warningsOf,
} from "../../src/canvas/paint.js";
import type { Diagram } from "../../src/core/index.js";

// The rules of the colors and the lines, at the interface of their module. Contrast on the page, and what the
// author sees of a choice, is tested in a browser, in the other files of this folder.

const read = (fields: object): Diagram => JSON.parse(JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields }));
const shop = { id: "shop", type: "system" as const, name: "shop" };

test("the text on a fill is the one that can be read, and a pale swatch takes the dark one", () => {
  expect(inkOn("#ffffff")).toBe("#26221c");
  expect(inkOn("#17305a")).toBe("#ffffff");
  expect(inkOn(PALE[0]!.fill)).toBe("#26221c");
});

test("a fill with no text chosen gets a readable one, and an existing box is dashed until the author chooses a line", () => {
  expect(boxPaint({ fillColor: "#dde8fc" })).toMatchObject({ "--box-fill": "#dde8fc", "--box-text": "#26221c" });
  expect(boxPaint({}, true)).toBeUndefined();
  expect(boxPaint({ lineWidth: 2 }, true)).toMatchObject({ "--box-border": "dashed" });
  expect(boxPaint({ lineType: "solid", lineWidth: 2 }, true)).toMatchObject({ "--box-border": "solid" });
});

test("a choice that is hard to read is said, and is kept all the same", () => {
  expect(warningsOf({ fillColor: "#dde8fc", textColor: "#ffffff" }, false)).toEqual(["This text is hard to read on this fill."]);
  expect(warningsOf({ textColor: "#f3f0ea" }, false)).toEqual(["This text is hard to read in light mode without a fill."]);
  expect(warningsOf({ lineColor: "#f3f0ea" }, true)).toEqual(["This line is hard to see in light mode."]);
  expect(warningsOf({ fillColor: "#dde8fc", textColor: "#26221c" }, false)).toEqual([]);
});

test("the drawing of a box takes the style of its id, and a fill anywhere is known", () => {
  const diagram = read({ elements: [shop], layout: { shop: { fillColor: "#dde8fc", lineColor: "#487cd4" } } });
  expect(lookOfBox(diagram, "shop")).toEqual(boxPaint({ fillColor: "#dde8fc", lineColor: "#487cd4" }));
  expect(anyFill(diagram)).toBe(true);
  expect(anyFill(read({ elements: [shop] }))).toBe(false);
});

test("copying a style from a box to an arrow takes only the line, and back to none clears every field", () => {
  const fromBox = { name: "shop", isArrow: false, style: { fillColor: "#dde8fc", lineColor: "#487cd4", textColor: "#26221c", lineType: "dashed" as const, lineWidth: 3 } };
  expect(copyingStyle(fromBox, { kind: "relation", id: "calls" })).toEqual({
    op: "style",
    target: { kind: "relation", id: "calls" },
    style: { lineColor: "#487cd4", lineType: "dashed", lineWidth: 3 },
  });
  expect(copyingStyle(fromBox, { kind: "element", id: "stock" })).toMatchObject({
    style: { fillColor: "#dde8fc", lineColor: "#487cd4", textColor: "#26221c", lineType: "dashed", lineWidth: 3 },
  });
  expect(DEFAULT_STYLE).toEqual({ fillColor: null, lineColor: null, textColor: null, lineType: null, lineWidth: null, lineShape: null });
});

test("the line shape of an arrow goes to another arrow, also when it is the one of the drawing, and never to a box", () => {
  const arrow = { name: "calls", isArrow: true, style: { lineShape: "elbow" as const, lineWidth: 2 } };
  expect(copyingStyle(arrow, { kind: "flow", id: "starts" })).toMatchObject({ style: { lineShape: "elbow", lineWidth: 2 } });
  expect(copyingStyle({ ...arrow, style: {} }, { kind: "relation", id: "reads" })).toMatchObject({ style: { lineShape: null } });
  const box = { kind: "element", id: "shop" } as const;
  for (const source of [arrow, { ...arrow, isArrow: false, style: {} }]) expect(copyingStyle(source, box)).not.toHaveProperty("style.lineShape");
});

test("a color that is still being chosen is shown, and one that cannot be read is left out", () => {
  const diagram = read({ elements: [shop], layout: { shop: { x: 0, y: 0 } } });
  const previewed = previewing(diagram, [
    { target: { kind: "element", id: "shop" }, title: "system shop", field: "fillColor", shown: "#dde8fc", operation: { op: "style", target: { kind: "element", id: "shop" }, style: { fillColor: "#dde8fc" } }, before: "", messages: [] },
    { target: { kind: "element", id: "shop" }, title: "system shop", field: "lineColor", shown: "blue", operation: { op: "style", target: { kind: "element", id: "shop" }, style: { lineColor: "blue" } }, before: "", messages: ["no"] },
  ]);
  expect(previewed.layout).toEqual({ shop: { x: 0, y: 0, fillColor: "#dde8fc" } });
});
