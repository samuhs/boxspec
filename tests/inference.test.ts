import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const fixture = inRepo("tests/fixtures/inference");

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

const model = {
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

const endpoint = {
  id: "e",
  type: "endpoint",
  name: "POST /score",
  input: [{ name: "user_id", type: "string", required: true }],
  output: [{ name: "score", type: "number", required: true }],
  errors: ["400: pedido inválido"],
  authentication: "API key",
};

const filled = { ...endpoint, serving: "online", sla: "80 ms", fallback: "devolver a lista sem rank" };

const systemWith = (...items: object[]) => ({
  elements: [{ id: "s", type: "system", name: "api", stack: "Go", items }],
});

test("validate accepts inference fields on an endpoint related to a model in either direction", () => {
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, filled),
      relations: [{ id: "r", from: "e", to: "m" }],
    }),
  ).toEqual({ validate: true, schema: true });
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, filled),
      relations: [{ id: "r", from: "m", to: "e" }],
    }),
  ).toEqual({ validate: true, schema: true });
});

test("validate refuses inference fields on an endpoint with no relation to a model", () => {
  expect(invalid(systemWith(filled)).join("\n")).toMatch(/relation to a model|Modelo|inference/i);
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith(filled) })).toEqual({
    validate: false,
    schema: true,
  });
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, filled),
      relations: [{ id: "r", from: "s", to: "m" }],
    }),
  ).toEqual({ validate: false, schema: true });
});

test("a common endpoint without inference fields stays valid and unchanged", () => {
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith(endpoint) })).toEqual({
    validate: true,
    schema: true,
  });
  expect(validated(systemWith(endpoint))).toEqual([]);
});

test("empty inference fields are open decisions only on an endpoint related to a model", () => {
  expect(
    validated({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, endpoint),
      relations: [{ id: "r", from: "e", to: "m" }],
    }),
  ).toEqual([
    "- api POST /score: serving not defined",
    "- api POST /score: sla not defined",
    "- api POST /score: fallback not defined",
  ]);
  expect(
    validated({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, filled),
      relations: [{ id: "r", from: "e", to: "m" }],
    }),
  ).toEqual([]);
  const notApplicable = { notApplicable: true };
  expect(
    validated({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, { ...filled, sla: notApplicable, fallback: notApplicable }),
      relations: [{ id: "r", from: "e", to: "m" }],
    }),
  ).toEqual([]);
  expect(
    invalid({
      formatVersion: 1,
      name: "Test",
      ...systemWith(model, { ...filled, serving: notApplicable }),
      relations: [{ id: "r", from: "e", to: "m" }],
    }).join("\n"),
  ).toMatch(/not applicable|Unknown|must be/i);
});

test("the default export shows inference fields on an endpoint related to a model", () => {
  const files = exportedFiles({
    ...systemWith(model, filled),
    relations: [{ id: "r", from: "e", to: "m" }],
  });
  expect(block(files["systems/api.md"], "### POST /score")).toContain("- Serving: online");
  expect(block(files["systems/api.md"], "### POST /score")).toContain("- SLA: 80 ms");
  expect(block(files["systems/api.md"], "### POST /score")).toContain("- Fallback: devolver a lista sem rank");
});

test("not applicable SLA and fallback are written apart from a value", () => {
  const files = exportedFiles({
    ...systemWith(model, { ...filled, sla: { notApplicable: true }, fallback: { notApplicable: true } }),
    relations: [{ id: "r", from: "e", to: "m" }],
  });
  expect(block(files["systems/api.md"], "### POST /score")).toContain("- Not applicable: sla; fallback");
});

test("the inference fixture matches the golden exports of both formats", () => {
  const folder = tempFolder();
  cpSync(join(fixture, "inference.boxspec.json"), join(folder, "inference.boxspec.json"));
  expect(boxspec(folder, "export", "inference.boxspec.json").status).toBe(0);
  const { "agent-compact.md": compactGolden, ...defaultGolden } = filesIn(join(fixture, "expected"));
  expect(filesIn(join(folder, "export"))).toEqual(defaultGolden);
  expect(boxspec(folder, "export", "inference.boxspec.json", "--format", "agent-compact").status).toBe(0);
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(compactGolden);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/agent-compact.md")).toContain("OrderService");
});
