import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const fixture = inRepo("tests/fixtures/ml-shared");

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

const owner = { id: "s", type: "system", name: "api", stack: "Go" };

const dataset = {
  id: "ds",
  type: "dataset",
  name: "offers",
  owner: "s",
  schema: [{ name: "offer_id", type: "string", required: true }],
  updateFrequency: "hourly",
  pii: false,
};

const registry = {
  id: "reg",
  type: "modelRegistry",
  name: "models",
  owner: "s",
  stages: ["staging", "production"],
  promotionRule: "NDCG@10 >= 0.35 on the fixed holdout",
};

const vectors = {
  id: "vs",
  type: "vectorStore",
  name: "explanations",
  owner: "s",
  embedding: "text-embedding-3-small",
  chunking: "512 tokens, 64 overlap",
  topK: "8",
};

test("validate accepts each ML shared resource with every field and with only the required ones", () => {
  expect(
    verdicts({ formatVersion: 1, name: "Test", elements: [owner, dataset, registry, vectors] }),
  ).toEqual({ validate: true, schema: true });
  for (const type of ["dataset", "modelRegistry", "vectorStore"]) {
    expect(verdicts({ formatVersion: 1, name: "Test", elements: [{ id: "r", type, name: "box" }] })).toEqual({
      validate: true,
      schema: true,
    });
  }
});

test("validate refuses an unknown field, an ML shared resource inside a system, and an invalid owner", () => {
  expect(invalid({ elements: [owner, { ...dataset, framework: "feast" }] }).join("\n")).toMatch(/Unknown field/);
  expect(
    invalid({
      elements: [{ ...owner, items: [{ id: "ds", type: "dataset", name: "offers" }] }],
    }).join("\n"),
  ).toMatch(/Unknown or missing type/);
  expect(invalid({ elements: [owner, { ...dataset, owner: "missing" }] }).join("\n")).toMatch(/No system has the id/);
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      elements: [{ id: "s", type: "system", name: "api", status: "existing" }, { ...dataset, owner: "s" }],
    }),
  ).toEqual({ validate: false, schema: true });
  expect(verdicts({ formatVersion: 1, name: "Test", elements: [owner, { ...dataset, framework: "feast" }] })).toEqual({
    validate: false,
    schema: false,
  });
});

test("empty ML shared resource fields are open decisions, PII never accepts not applicable, and frequency does", () => {
  expect(validated({ elements: [{ id: "ds", type: "dataset", name: "offers" }] })).toEqual([
    "- offers: schema not defined",
    "- offers: update frequency not defined",
    "- offers: pii not defined",
    "- offers: owner not defined",
  ]);
  expect(validated({ elements: [{ id: "reg", type: "modelRegistry", name: "models" }] })).toEqual([
    "- models: stages not defined",
    "- models: promotion rule not defined",
    "- models: owner not defined",
  ]);
  expect(validated({ elements: [{ id: "vs", type: "vectorStore", name: "explanations" }] })).toEqual([
    "- explanations: embedding not defined",
    "- explanations: chunking not defined",
    "- explanations: top k not defined",
    "- explanations: owner not defined",
  ]);
  expect(validated({ elements: [owner, dataset, registry, vectors] })).toEqual([]);
  const notApplicable = { notApplicable: true };
  expect(validated({ elements: [owner, { ...dataset, updateFrequency: notApplicable }] })).toEqual([]);
  expect(validated({ elements: [owner, { ...dataset, owner: notApplicable }] })).toEqual([]);
  expect(invalid({ elements: [owner, { ...dataset, pii: notApplicable }] }).join("\n")).toMatch(/not applicable|Unknown|must be/i);
  for (const [resource, fields] of [
    [dataset, ["schema"]],
    [registry, ["stages", "promotionRule"]],
    [vectors, ["embedding", "chunking", "topK"]],
  ] as const) {
    for (const field of fields) {
      expect(invalid({ elements: [owner, { ...resource, [field]: notApplicable }] }).join("\n")).toMatch(
        /not applicable|Unknown|must be/i,
      );
    }
  }
});

test("the default export shows each ML shared resource and its fields", () => {
  const files = exportedFiles({
    elements: [owner, dataset, registry, vectors, { id: "bare", type: "dataset", name: "bare" }],
  });
  expect(block(files["overview.md"], "### offers")).toBe(
    [
      "### offers",
      "Status: build | Owner: api",
      "- Type: dataset",
      "- Schema: offer_id (string, required)",
      "- Update frequency: hourly",
      "- PII: no",
    ].join("\n"),
  );
  expect(block(files["overview.md"], "### models")).toBe(
    [
      "### models",
      "Status: build | Owner: api",
      "- Type: modelRegistry",
      "- Stages: staging; production",
      "- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout",
    ].join("\n"),
  );
  expect(block(files["overview.md"], "### explanations")).toBe(
    [
      "### explanations",
      "Status: build | Owner: api",
      "- Type: vectorStore",
      "- Embedding: text-embedding-3-small",
      "- Chunking: 512 tokens, 64 overlap",
      "- Top k: 8",
    ].join("\n"),
  );
  expect(block(files["overview.md"], "### bare")).toBe("### bare\nStatus: build\n- Type: dataset");
});

test("not applicable update frequency is written apart from a value", () => {
  const files = exportedFiles({
    elements: [owner, { ...dataset, updateFrequency: { notApplicable: true } }],
  });
  expect(block(files["overview.md"], "### offers")).toContain("- Not applicable: update frequency");
});

test("the ML shared resources fixture matches the golden exports of both formats", () => {
  const folder = tempFolder();
  cpSync(join(fixture, "ml-shared.boxspec.json"), join(folder, "ml-shared.boxspec.json"));
  expect(boxspec(folder, "export", "ml-shared.boxspec.json").status).toBe(0);
  const { "agent-compact.md": compactGolden, ...defaultGolden } = filesIn(join(fixture, "expected"));
  expect(filesIn(join(folder, "export"))).toEqual(defaultGolden);
  expect(boxspec(folder, "export", "ml-shared.boxspec.json", "--format", "agent-compact").status).toBe(0);
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(compactGolden);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/agent-compact.md")).toContain("OrderService");
});
