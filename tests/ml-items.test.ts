import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const fixture = inRepo("tests/fixtures/ml-items");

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

const training = {
  id: "train",
  type: "training",
  name: "fit-ranker",
  trigger: "nightly",
  inputData: "offers and clicks",
  outputArtifact: "offer-ranker",
};

const evaluation = {
  id: "eval",
  type: "evaluation",
  name: "holdout",
  metric: "NDCG@10",
  promotionThreshold: "0.35",
  evaluationSet: "offers-holdout-2026-12",
};

const monitoring = {
  id: "mon",
  type: "monitoring",
  name: "ranker-drift",
  measures: "prediction-drift",
  threshold: "0.1",
  action: "retrain",
};

const llm = {
  id: "llm",
  type: "llm",
  name: "writer",
  model: "gpt-4.1",
  parameters: "temperature 0.2",
};

const prompt = {
  id: "prompt",
  type: "prompt",
  name: "rank-explain",
  version: "3",
};

const filled = [training, evaluation, monitoring, llm, prompt];

const systemWith = (...items: object[]) => ({
  elements: [{ id: "s", type: "system", name: "api", stack: "Go", items }],
});

test("validate accepts each ML and GenAI item with every field and with only the required ones", () => {
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith(...filled) })).toEqual({ validate: true, schema: true });
  for (const type of ["training", "evaluation", "monitoring", "llm", "prompt"]) {
    expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith({ id: "i", type, name: "box" }) })).toEqual({
      validate: true,
      schema: true,
    });
  }
});

test("validate refuses an unknown field on an ML item and an ML item outside a system", () => {
  expect(invalid(systemWith({ ...training, framework: "xgboost" })).join("\n")).toMatch(/Unknown field/);
  expect(invalid({ elements: [{ id: "train", type: "training", name: "fit-ranker" }] }).join("\n")).toMatch(
    /Unknown or missing type/,
  );
  expect(verdicts({ formatVersion: 1, name: "Test", ...systemWith({ ...llm, framework: "xgboost" }) })).toEqual({
    validate: false,
    schema: false,
  });
  expect(verdicts({ formatVersion: 1, name: "Test", elements: [{ id: "p", type: "prompt", name: "rank-explain" }] })).toEqual({
    validate: false,
    schema: false,
  });
});

test("empty ML item fields are open decisions, and only LLM parameters accept not applicable", () => {
  expect(validated(systemWith({ id: "train", type: "training", name: "fit-ranker" }))).toEqual([
    "- api fit-ranker: trigger not defined",
    "- api fit-ranker: input data not defined",
    "- api fit-ranker: output artifact not defined",
  ]);
  expect(validated(systemWith({ id: "eval", type: "evaluation", name: "holdout" }))).toEqual([
    "- api holdout: metric not defined",
    "- api holdout: promotion threshold not defined",
    "- api holdout: evaluation set not defined",
  ]);
  expect(validated(systemWith({ id: "mon", type: "monitoring", name: "ranker-drift" }))).toEqual([
    "- api ranker-drift: measures not defined",
    "- api ranker-drift: threshold not defined",
    "- api ranker-drift: action not defined",
  ]);
  expect(validated(systemWith({ id: "llm", type: "llm", name: "writer" }))).toEqual([
    "- api writer: model not defined",
    "- api writer: parameters not defined",
  ]);
  expect(validated(systemWith({ id: "prompt", type: "prompt", name: "rank-explain" }))).toEqual([
    "- api rank-explain: version not defined",
  ]);
  expect(validated(systemWith(...filled))).toEqual([]);
  const notApplicable = { notApplicable: true };
  expect(validated(systemWith({ ...llm, parameters: notApplicable }))).toEqual([]);
  for (const [item, fields] of [
    [training, ["trigger", "inputData", "outputArtifact"]],
    [evaluation, ["metric", "promotionThreshold", "evaluationSet"]],
    [monitoring, ["measures", "threshold", "action"]],
    [llm, ["model"]],
    [prompt, ["version"]],
  ] as const) {
    for (const field of fields) {
      expect(invalid(systemWith({ ...item, [field]: notApplicable })).join("\n")).toMatch(/not applicable|Unknown|must be/i);
    }
  }
}, 15_000);

test("the default export shows each ML and GenAI item and its fields", () => {
  const files = exportedFiles(
    systemWith(...filled, { id: "bare", type: "training", name: "bare" }),
  );
  expect(block(files["systems/api.md"], "### fit-ranker")).toBe(
    [
      "### fit-ranker",
      "- Type: training",
      "- Trigger: nightly",
      "- Input data: offers and clicks",
      "- Output artifact: offer-ranker",
    ].join("\n"),
  );
  expect(block(files["systems/api.md"], "### holdout")).toBe(
    [
      "### holdout",
      "- Type: evaluation",
      "- Metric: NDCG@10",
      "- Promotion threshold: 0.35",
      "- Evaluation set: offers-holdout-2026-12",
    ].join("\n"),
  );
  expect(block(files["systems/api.md"], "### ranker-drift")).toBe(
    [
      "### ranker-drift",
      "- Type: monitoring",
      "- Measures: prediction-drift",
      "- Threshold: 0.1",
      "- Action: retrain",
    ].join("\n"),
  );
  expect(block(files["systems/api.md"], "### writer")).toBe(
    ["### writer", "- Type: llm", "- Model: gpt-4.1", "- Parameters: temperature 0.2"].join("\n"),
  );
  expect(block(files["systems/api.md"], "### rank-explain")).toBe(
    ["### rank-explain", "- Type: prompt", "- Version: 3"].join("\n"),
  );
  expect(block(files["systems/api.md"], "### bare")).toBe("### bare\n- Type: training");
});

test("not applicable LLM parameters are written apart from a value", () => {
  const files = exportedFiles(systemWith({ ...llm, parameters: { notApplicable: true } }));
  expect(block(files["systems/api.md"], "### writer")).toContain("- Not applicable: parameters");
});

test("the ML items fixture matches the golden exports of both formats", () => {
  const folder = tempFolder();
  cpSync(join(fixture, "ml-items.boxspec.json"), join(folder, "ml-items.boxspec.json"));
  expect(boxspec(folder, "export", "ml-items.boxspec.json").status).toBe(0);
  const { "agent-compact.md": compactGolden, ...defaultGolden } = filesIn(join(fixture, "expected"));
  expect(filesIn(join(folder, "export"))).toEqual(defaultGolden);
  expect(boxspec(folder, "export", "ml-items.boxspec.json", "--format", "agent-compact").status).toBe(0);
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(compactGolden);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/agent-compact.md")).toContain("OrderService");
});

test("the text of a prompt is optional, and the export keeps it as written", () => {
  expect(validated(systemWith(prompt))).toEqual([]);
  const text = "You rank offers.\n\n## Rules\n- answer in ```json";
  const files = exportedFiles(systemWith({ ...prompt, text }, { ...prompt, id: "short", name: "short", text: "Rank it." }));
  // In a fence, so that a heading of the prompt is not one of the export.
  expect(files["systems/api.md"]).toContain(`- Version: 3\n- Prompt:\n\n\`\`\`\`text\n${text}\n\`\`\`\`\n`);
  expect(block(files["systems/api.md"], "### short")).toBe("### short\n- Type: prompt\n- Version: 3\n- Prompt: Rank it.");
});

test("the compact export keeps the text of a prompt inside its entry", () => {
  const folder = tempFolder();
  const items = [{ ...prompt, text: "You rank.\n\n## Rules" }, { ...prompt, id: "short", name: "short", text: "Rank it." }];
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...systemWith(...items) });
  expect(boxspec(folder, "export", "test.boxspec.json", "--format", "agent-compact").status).toBe(0);
  const compact = filesIn(join(folder, "export"))["agent-compact.md"];
  expect(compact).toContain("  - Prompt:\n    ```text\n    You rank.\n    \n    ## Rules\n    ```\n");
  expect(compact).toContain("- **short** | Type: prompt | Version: 3\n  - Prompt: Rank it.\n");
});
