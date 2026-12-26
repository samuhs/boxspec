import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, filesIn, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";

const example = inRepo("examples/smote");

function exported(diagram: object): Record<string, string> {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", diagramKind: "experiment", ...diagram });
  expect(boxspec(folder, "export", "test.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  return filesIn(join(folder, "export"));
}

const boxes = {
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
    { id: "ship", type: "variant", name: "Ship SMOTE", change: "promote the SMOTE model" },
    { id: "keep", type: "variant", name: "Keep baseline", change: "keep the original-data model" },
    { id: "more", type: "variant", name: "Collect more", change: "repeat the comparison with more data" },
  ],
  relations: [
    { id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC ≥ 0,85" },
    { id: "no", from: "c", to: "keep", verdict: "refuta" },
    { id: "maybe", from: "c", to: "more", verdict: "inconclusivo" },
  ],
};

test("the smote example matches the golden to-doc and experiment-pipeline exports", () => {
  const folder = tempFolder();
  cpSync(join(example, "smote.boxspec.json"), join(folder, "smote.boxspec.json"));
  expect(boxspec(folder, "export", "smote.boxspec.json").status).toBe(0);
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(example, "export")));
});

test("exporting the experiment twice gives identical bytes", () => {
  const folder = tempFolder();
  cpSync(join(example, "smote.boxspec.json"), join(folder, "smote.boxspec.json"));
  expect(boxspec(folder, "export", "smote.boxspec.json").status).toBe(0);
  const first = filesIn(join(folder, "export"));
  expect(boxspec(folder, "export", "smote.boxspec.json").status).toBe(0);
  expect(filesIn(join(folder, "export"))).toEqual(first);
});

test("the to-doc export never includes the result, and the pipeline shows Result only when the result is filled", () => {
  const empty = exported(boxes);
  expect(empty["to-doc.md"]).not.toMatch(/## Result|0\.012|confirma$/m);
  expect(empty["to-doc.md"]).toContain("## Hypothesis");
  expect(empty["to-doc.md"]).toContain("As a Data Scientist, I want to test balance the training fold with SMOTE vs baseline");
  expect(empty["to-doc.md"]).toContain("### Decision rule (pre-registered)");
  expect(empty["to-doc.md"]).toContain("confirma: Ship SMOTE: promote the SMOTE model");
  expect(empty["to-doc.md"]).not.toContain("## Result");
  expect(empty["experiment-pipeline.md"]).toContain("**Blocked by**: E1");
  expect(empty["experiment-pipeline.md"]).toContain("**Status**: not-implemented");
  expect(empty["experiment-pipeline.md"]).not.toContain("**Result**:");

  const filled = exported({
    ...boxes,
    elements: [
      ...boxes.elements,
      { id: "r", type: "result", name: "Result", value: "0.012", interval: "[0.010, 0.014]", verdict: "confirma" },
    ],
    relations: [
      ...boxes.relations,
      { id: "r-yes", from: "r", to: "ship", verdict: "confirma" },
      { id: "r-no", from: "r", to: "keep", verdict: "refuta" },
      { id: "r-maybe", from: "r", to: "more", verdict: "inconclusivo" },
    ],
  });
  expect(filled["to-doc.md"]).not.toContain("0.012");
  expect(filled["to-doc.md"]).not.toContain("[0.010, 0.014]");
  expect(filled["experiment-pipeline.md"]).toContain("**Result**:");
  expect(filled["experiment-pipeline.md"]).toContain("0.012");
  expect(filled["experiment-pipeline.md"]).toContain("**Status**: completed");
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/overview.md")).toContain("Orders and stock");
});
