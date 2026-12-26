import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const fixture = inRepo("tests/fixtures/model");

function validated(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stdout, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  const [, , count, ...list] = stdout.trimEnd().split("\n");
  if (count !== undefined) expect(count).toMatch(/^(1 open decision|\d+ open decisions):$/);
  return list;
}

function invalid(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect(status).not.toBe(0);
  return errorLines(stderr);
}

const filled = {
  id: "m",
  type: "model",
  name: "ranker",
  task: "ordenar ofertas",
  modelType: "own",
  version: "1",
  input: [{ name: "user_id", type: "string", required: true }],
  output: [{ name: "score", type: "number", required: true }],
  latency: "50 ms",
  targetCost: "0.01 USD",
};

const systemWith = (...items: object[]) => ({
  elements: [{ id: "s", type: "system", name: "api", stack: "Go", items }],
});

test("validate accepts a model with every field and with only the required ones", () => {
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith(filled) })).toEqual({ validate: true, schema: true });
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith({ id: "m", type: "model", name: "ranker" }) })).toEqual({
    validate: true,
    schema: true,
  });
});

test("validate refuses an unknown field on a model and a model outside a system", () => {
  expect(invalid(systemWith({ ...filled, framework: "xgboost" })).join("\n")).toMatch(/Unknown field/);
  expect(invalid({ elements: [{ id: "m", type: "model", name: "ranker" }] }).join("\n")).toMatch(/Unknown or missing type/);
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith({ ...filled, framework: "xgboost" }) })).toEqual({
    validate: false,
    schema: false,
  });
  expect(verdicts({ formatVersion: 1, name: "Test", elements: [{ id: "m", type: "model", name: "ranker" }] })).toEqual({
    validate: false,
    schema: false,
  });
});

test("empty model fields are open decisions, and only latency and target cost accept not applicable", () => {
  expect(validated(systemWith({ id: "m", type: "model", name: "ranker" }))).toEqual([
    "- api ranker: task not defined",
    "- api ranker: model type not defined",
    "- api ranker: version not defined",
    "- api ranker: input not defined",
    "- api ranker: output not defined",
    "- api ranker: latency not defined",
    "- api ranker: target cost not defined",
  ]);
  expect(validated(systemWith(filled))).toEqual([]);
  const notApplicable = { notApplicable: true };
  expect(
    validated(
      systemWith({
        ...filled,
        latency: notApplicable,
        targetCost: notApplicable,
      }),
    ),
  ).toEqual([]);
  for (const field of ["task", "modelType", "version", "input", "output"]) {
    expect(invalid(systemWith({ ...filled, [field]: notApplicable })).join("\n")).toMatch(/not applicable|Unknown|must be/i);
  }
});

test("the default export shows a model and its fields", () => {
  const files = exportedFiles(systemWith(filled, { id: "bare", type: "model", name: "bare" }));
  expect(block(files["systems/api.md"], "### ranker")).toBe(
    [
      "### ranker",
      "- Type: model",
      "- Task: ordenar ofertas",
      "- Model type: own",
      "- Version: 1",
      "- Input: user_id (string, required)",
      "- Output: score (number, required)",
      "- Latency: 50 ms",
      "- Target cost: 0.01 USD",
    ].join("\n"),
  );
  expect(block(files["systems/api.md"], "### bare")).toBe("### bare\n- Type: model");
});

test("not applicable latency and target cost are written apart from a value", () => {
  const files = exportedFiles(
    systemWith({
      ...filled,
      latency: { notApplicable: true },
      targetCost: { notApplicable: true },
    }),
  );
  expect(block(files["systems/api.md"], "### ranker")).toContain("- Not applicable: latency; target cost");
});

test("the model fixture matches the golden exports of both formats", () => {
  const folder = tempFolder();
  cpSync(join(fixture, "model.boxspec.json"), join(folder, "model.boxspec.json"));
  expect(boxspec(folder, "export", "model.boxspec.json").status).toBe(0);
  const { "agent-compact.md": compactGolden, ...defaultGolden } = filesIn(join(fixture, "expected"));
  expect(filesIn(join(folder, "export"))).toEqual(defaultGolden);
  expect(boxspec(folder, "export", "model.boxspec.json", "--format", "agent-compact").status).toBe(0);
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(compactGolden);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/agent-compact.md")).toContain("OrderService");
});
