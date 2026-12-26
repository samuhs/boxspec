import { expect, test } from "vitest";
import { boxspec, errorLines, tempFolder, writeDiagram } from "./cli.js";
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

const boxes = [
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
    id: "d",
    type: "data",
    name: "Credit default",
    source: "UCI",
    timeWindow: "2005",
    analysisUnit: "client",
    target: "default",
    split: "temporal",
    leakageRules: "Fit SMOTE only inside the training fold.",
  },
  { id: "c", type: "decisionCriterion", name: "Decision criterion", rule: "AP gap entirely above +0.01" },
  { id: "ship", type: "variant", name: "Ship SMOTE", change: "promote SMOTE" },
  { id: "keep", type: "baseline", name: "Keep baseline", current: "original data" },
  { id: "more", type: "protocol", name: "Collect more", seeds: "42", repetitions: "5", resampling: "bootstrap", confidenceLevel: "95%", computeBudget: "1h" },
];

const branches = [
  { id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC ≥ 0,85" },
  { id: "no", from: "c", to: "keep", verdict: "refuta" },
  { id: "maybe", from: "c", to: "more", verdict: "inconclusivo" },
];

const experiment = (extra: object = {}) => ({
  diagramKind: "experiment",
  elements: boxes,
  relations: branches,
  ...extra,
});

test("validate accepts branch arrows with a verdict and an optional one-line condition", () => {
  expect(verdicts({ formatVersion: 1, name: "Test", ...experiment() })).toEqual({ validate: true, schema: true });
  expect(validated(experiment())).toEqual([]);
});

test("a verdict outside the three values and a condition with more than one line are refused", () => {
  expect(
    invalid(experiment({ relations: [{ id: "yes", from: "c", to: "ship", verdict: "maybe" }] })).join("\n"),
  ).toMatch(/confirma|refuta|inconclusivo|Unknown/i);
  expect(
    invalid(
      experiment({
        relations: [{ id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC\n≥ 0,85" }],
      }),
    ).join("\n"),
  ).toMatch(/single line|line break/i);
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      ...experiment({ relations: [{ id: "yes", from: "c", to: "ship", verdict: "confirms" }] }),
    }),
  ).toEqual({ validate: false, schema: false });
});

test("a branch arrow that does not leave the decision criterion or the result is refused", () => {
  expect(
    invalid(experiment({ relations: [{ id: "bad", from: "h", to: "ship", verdict: "confirma" }] })).join("\n"),
  ).toMatch(/decision criterion|result|branch/i);
  expect(
    invalid({
      elements: [
        { id: "a", type: "system", name: "a" },
        { id: "b", type: "system", name: "b" },
      ],
      relations: [{ id: "r", from: "a", to: "b", verdict: "confirma" }],
    }).join("\n"),
  ).toMatch(/experiment|architecture|verdict/i);
});

test("a missing verdict on the decision criterion is an open decision, and a duplicate verdict is an error", () => {
  expect(
    validated(
      experiment({
        relations: [
          { id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC ≥ 0,85" },
          { id: "no", from: "c", to: "keep", verdict: "refuta" },
        ],
      }),
    ),
  ).toEqual(["- Decision criterion: branch inconclusivo not defined"]);
  expect(
    invalid(
      experiment({
        relations: [
          ...branches,
          { id: "yes-2", from: "c", to: "keep", verdict: "confirma" },
        ],
      }),
    ).join("\n"),
  ).toMatch(/confirma|duplicate|already|same verdict/i);
});

test("an empty or absent result without branches does not warn, and a filled result missing a branch is an open decision", () => {
  expect(validated(experiment({ elements: [...boxes, { id: "r", type: "result", name: "Result" }] }))).toEqual([]);
  expect(validated(experiment())).toEqual([]);
  expect(
    validated(
      experiment({
        elements: [
          ...boxes,
          { id: "r", type: "result", name: "Result", value: "0.012", interval: "[0.010, 0.014]", verdict: "confirma" },
        ],
      }),
    ),
  ).toEqual([
    "- Result: branch confirma not defined",
    "- Result: branch refuta not defined",
    "- Result: branch inconclusivo not defined",
  ]);
});

