import { expect, test } from "vitest";
import { applyOperations, type Operation } from "../src/core/index.js";
import { formatText } from "../src/mcp/format-text.js";
import { boxspec, exportedFiles, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const drawn = {
  formatVersion: 1,
  name: "Test",
  elements: [
    { id: "shop", type: "system", name: "shop", items: [{ id: "create", type: "endpoint", name: "POST /orders" }] },
    { id: "rates", type: "database", name: "rates" },
  ],
  relations: [{ id: "reads", from: "create", to: "rates" }],
  shapes: [{ id: "check", shape: "diamond", text: "tem estoque?" }],
  flows: [{ id: "starts", from: "create", to: "check" }],
};
const text = JSON.stringify(drawn);
const inDrawing = (value: string): Operation => ({ op: "set", target: { kind: "diagram" }, field: "lineShape", value });

test.each(["curved", "elbow", "straight"])("the drawing and an arrow can be %s, and no exported text says it", (lineShape) => {
  const shaped = { ...drawn, lineShape, layout: { reads: { lineShape }, starts: { lineShape } } };
  expect(verdicts(shaped)).toEqual({ validate: true, schema: true });
  expect(exportedFiles(shaped)).toEqual(exportedFiles(drawn));
});

test("operations give a line shape to the drawing and to an arrow, and take both away", () => {
  const styled = (kind: "relation" | "flow", id: string, lineShape: string | null): Operation => ({ op: "style", target: { kind, id }, style: { lineShape } });
  const done = applyOperations(text, [inDrawing("elbow"), styled("relation", "reads", "straight"), styled("flow", "starts", "curved")]);
  expect(done).toMatchObject({
    ok: true,
    summary:
      "Set lineShape of the diagram to elbow. " +
      "Changed the style of relation POST /orders -> rates: lineShape straight. " +
      "Changed the style of flow POST /orders -> tem estoque?: lineShape curved.",
  });
  const source = done.ok ? done.source : "";
  expect(JSON.parse(source)).toEqual({ ...drawn, lineShape: "elbow", layout: { reads: { lineShape: "straight" }, starts: { lineShape: "curved" } } });
  const back = applyOperations(source, [
    { op: "clear", target: { kind: "diagram" }, field: "lineShape" },
    styled("relation", "reads", null),
    styled("flow", "starts", null),
  ]);
  expect(back.ok && JSON.parse(back.source)).toEqual(drawn);
});

test("an agent is told of the line shapes, for both kinds of drawing", () => {
  for (const kind of ["architecture", "experiment"] as const) expect(formatText(kind)).toContain('- lineShape: "curved" | "elbow" | "straight"');
});

test("a line shape that does not exist, or of a box, is refused in plain words", () => {
  const styled = (target: { kind: "relation" | "element"; id: string }, lineShape: string): Operation => ({ op: "style", target, style: { lineShape } });
  expect(applyOperations(text, [inDrawing("zigzag")])).toEqual({
    ok: false,
    messages: ["lineShape: Unknown line shape. Use one of: curved, elbow, straight."],
  });
  expect(applyOperations(text, [styled({ kind: "relation", id: "reads" }, "zigzag")])).toEqual({
    ok: false,
    messages: ["Use one of: curved, elbow, straight."],
  });
  expect(applyOperations(text, [styled({ kind: "element", id: "shop" }, "elbow")])).toEqual({
    ok: false,
    messages: ["Only a relation or a flow has a line shape."],
  });
});

test("in a file, one that the drawing cannot use is a warning, as any other style", () => {
  const folder = tempFolder();
  writeDiagram(folder, { ...drawn, layout: { reads: { lineShape: "zigzag" }, shop: { lineShape: "elbow" } } });
  const { status, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect(status).toBe(0);
  expect(stderr.trimEnd().split("\n")).toEqual(expect.arrayContaining([
    "Warning: layout.reads.lineShape: Use one of: curved, elbow, straight. The drawing ignores it.",
    "Warning: layout.shop.lineShape: Only a relation or a flow has a line shape. The drawing ignores it.",
  ]));
});
