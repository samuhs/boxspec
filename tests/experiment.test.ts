import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, errorLines, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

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
  diagramKind: "experiment",
  elements: [
    {
      id: "h",
      type: "hypothesis",
      name: "SMOTE raises AP",
      statement: "SMOTE raises average precision by more than 0.01 over the baseline.",
      h0: "The AP gap is at most 0.01.",
      h1: "The AP gap is greater than 0.01.",
      minimumEffect: "0.01 AP",
    },
    {
      id: "p",
      type: "premises",
      name: "Premises",
      premises: [{ assumption: "One row is one client.", check: "Count distinct ids." }],
    },
    {
      id: "d",
      type: "data",
      name: "Credit default",
      source: "UCI Default of Credit Card Clients",
      timeWindow: "2005",
      analysisUnit: "client",
      target: "default payment next month",
      split: "temporal",
      leakageRules: "Fit SMOTE only inside the training fold.",
    },
    { id: "b", type: "baseline", name: "Original data", current: "same model on the original data", reference: "AP 0.553" },
    { id: "v", type: "variant", name: "SMOTE", change: "balance the training fold with SMOTE" },
    {
      id: "m",
      type: "metric",
      name: "Metrics",
      primary: "AP",
      primaryDirection: "higher",
      secondary: [{ name: "ROC AUC", direction: "higher" }],
      guardrails: [{ name: "latency", direction: "lower", online: true }],
    },
    {
      id: "pr",
      type: "protocol",
      name: "Protocol",
      seeds: "42 to 46",
      repetitions: "5",
      resampling: "StratifiedKFold, 5 folds",
      confidenceLevel: "95%",
      computeBudget: "one CPU hour",
    },
    { id: "c", type: "decisionCriterion", name: "Decision criterion", rule: "AP gap entirely above +0.01" },
    { id: "r", type: "result", name: "Result" },
  ],
  relations: [
    { id: "yes", from: "c", to: "v", verdict: "confirma", condition: "AUC ≥ 0,85" },
    { id: "no", from: "c", to: "b", verdict: "refuta" },
    { id: "maybe", from: "c", to: "pr", verdict: "inconclusivo" },
  ],
};

test("a 0.2.0 diagram without diagramKind is read as architecture and the file is not rewritten", () => {
  const source = readInRepo("examples/orders/orders.boxspec.json");
  expect(source).not.toContain("diagramKind");
  const folder = tempFolder();
  const path = join(folder, "orders.boxspec.json");
  writeFileSync(path, source);
  const { status, stdout, stderr } = boxspec(folder, "validate", "orders.boxspec.json");
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  expect(stdout).toContain("orders.boxspec.json is valid.");
  expect(readFileSync(path, "utf8")).toBe(source);
  expect(verdicts(JSON.parse(source))).toEqual({ validate: true, schema: true });
});

test("validate accepts an experiment diagram with every box and with only the required ones empty", () => {
  expect(verdicts({ formatVersion: 1, name: "Test", ...filled })).toEqual({ validate: true, schema: true });
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      diagramKind: "experiment",
      elements: [
        { id: "h", type: "hypothesis", name: "H" },
        { id: "d", type: "data", name: "D" },
        { id: "c", type: "decisionCriterion", name: "C" },
      ],
    }),
  ).toEqual({ validate: true, schema: true });
});

test("validate refuses an unknown diagramKind, an unknown field, and not applicable on experiment fields", () => {
  expect(invalid({ diagramKind: "pipeline", elements: [] }).join("\n")).toMatch(/architecture|experiment|Unknown/i);
  expect(
    invalid({
      diagramKind: "experiment",
      elements: [{ id: "h", type: "hypothesis", name: "H", framework: "xgboost" }],
    }).join("\n"),
  ).toMatch(/Unknown field/);
  expect(
    invalid({
      diagramKind: "experiment",
      elements: [{ id: "h", type: "hypothesis", name: "H", statement: { notApplicable: true } }],
    }).join("\n"),
  ).toMatch(/not applicable|Unknown|must be/i);
  expect(verdicts({ formatVersion: 1, name: "Test", diagramKind: "pipeline", elements: [] })).toEqual({
    validate: false,
    schema: false,
  });
});

test("an experiment box in an architecture diagram is refused, and so is an architecture box in an experiment", () => {
  expect(invalid({ elements: [{ id: "h", type: "hypothesis", name: "H" }] }).join("\n")).toMatch(
    /experiment|architecture|diagramKind/i,
  );
  expect(
    invalid({
      diagramKind: "architecture",
      elements: [{ id: "h", type: "hypothesis", name: "H" }],
    }).join("\n"),
  ).toMatch(/experiment|architecture|diagramKind/i);
  expect(
    invalid({
      diagramKind: "experiment",
      elements: [{ id: "s", type: "system", name: "api" }],
    }).join("\n"),
  ).toMatch(/experiment|architecture|diagramKind/i);
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      elements: [{ id: "h", type: "hypothesis", name: "H" }],
    }),
  ).toEqual({ validate: false, schema: true });
});

test("missing required experiment boxes and fields are reported as open decisions", () => {
  expect(validated({ diagramKind: "experiment", elements: [] })).toEqual([
    "- Test: hypothesis not defined",
    "- Test: data not defined",
    "- Test: decision criterion not defined",
  ]);
  expect(
    validated({
      diagramKind: "experiment",
      elements: [
        { id: "h", type: "hypothesis", name: "H" },
        { id: "d", type: "data", name: "D" },
        { id: "c", type: "decisionCriterion", name: "C" },
      ],
    }),
  ).toEqual([
    "- H: statement not defined",
    "- H: h0 not defined",
    "- H: h1 not defined",
    "- H: minimum effect not defined",
    "- D: source not defined",
    "- D: time window not defined",
    "- D: analysis unit not defined",
    "- D: target not defined",
    "- D: split not defined",
    "- D: leakage rules not defined",
    "- C: rule not defined",
    "- C: branch confirma not defined",
    "- C: branch refuta not defined",
    "- C: branch inconclusivo not defined",
  ]);
  expect(validated(filled)).toEqual([]);
});

test("empty fields of the other experiment boxes are open decisions, and none of them accepts not applicable", () => {
  expect(
    validated({
      ...filled,
      elements: filled.elements.map((element) => {
        if (element.type === "premises") return { id: "p", type: "premises", name: "Premises" };
        if (element.type === "baseline") return { id: "b", type: "baseline", name: "Original data" };
        if (element.type === "variant") return { id: "v", type: "variant", name: "SMOTE" };
        if (element.type === "metric") return { id: "m", type: "metric", name: "Metrics" };
        if (element.type === "protocol") return { id: "pr", type: "protocol", name: "Protocol" };
        return element;
      }),
    }),
  ).toEqual([
    "- Premises: premises not defined",
    "- Original data: current not defined",
    "- SMOTE: change not defined",
    "- Metrics: primary not defined",
    "- Metrics: primary direction not defined",
    "- Protocol: seeds not defined",
    "- Protocol: repetitions not defined",
    "- Protocol: resampling not defined",
    "- Protocol: confidence level not defined",
    "- Protocol: compute budget not defined",
  ]);
});

test("an empty result is valid and is not an open decision", () => {
  expect(validated(filled)).toEqual([]);
  expect(
    validated({
      ...filled,
      elements: filled.elements.map((element) =>
        element.id === "r" ? { id: "r", type: "result", name: "Result", value: "0.012", interval: "[0.010, 0.014]", verdict: "confirma" } : element,
      ),
    }),
  ).toEqual([
    "- Result: branch confirma not defined",
    "- Result: branch refuta not defined",
    "- Result: branch inconclusivo not defined",
  ]);
});

test("a second hypothesis, data box or decision criterion is refused, and a second variant is accepted", () => {
  expect(
    invalid({
      ...filled,
      elements: [...filled.elements, { id: "h2", type: "hypothesis", name: "Other" }],
    }).join("\n"),
  ).toMatch(/one|already|only one/i);
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      ...filled,
      elements: [...filled.elements, { id: "v2", type: "variant", name: "Oversample", change: "random oversampling" }],
    }),
  ).toEqual({ validate: true, schema: true });
});

test("an unknown split or result verdict is refused", () => {
  expect(
    invalid({
      diagramKind: "experiment",
      elements: [{ id: "d", type: "data", name: "D", split: "blocked" }],
    }).join("\n"),
  ).toMatch(/random|temporal|group|Unknown/i);
  expect(
    invalid({
      diagramKind: "experiment",
      elements: [{ id: "r", type: "result", name: "R", verdict: "maybe" }],
    }).join("\n"),
  ).toMatch(/confirma|refuta|inconclusivo|Unknown/i);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/overview.md")).toContain("Orders and stock");
  const folder = tempFolder();
  writeFileSync(join(folder, "orders.boxspec.json"), readInRepo("examples/orders/orders.boxspec.json"));
  expect(boxspec(folder, "export", "orders.boxspec.json").status).toBe(0);
  expect(readFileSync(join(folder, "export", "overview.md"), "utf8")).toBe(readInRepo("examples/orders/export/overview.md"));
});

test("pii of a dataset still never accepts not applicable", () => {
  expect(
    invalid({
      elements: [{ id: "ds", type: "dataset", name: "offers", pii: { notApplicable: true } }],
    }).join("\n"),
  ).toMatch(/not applicable|Unknown|must be|true or false/i);
});
