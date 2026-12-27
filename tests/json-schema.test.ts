import { describe, expect, test } from "vitest";
import { readInRepo } from "./cli.js";
import { publishedSchema, verdicts } from "./published-schema.js";

test("the published JSON Schema is the one the build generates from the definition used by validate", () => {
  const generated = readInRepo("dist/boxspec.schema.json");
  expect(publishedSchema, "Run `npm run schema` and commit schema/boxspec.schema.json").toBe(generated);
});

const withElements = (...elements: object[]) => ({ formatVersion: 1, name: "Test", elements });
const withSystem = (fields: object) => withElements({ id: "s", type: "system", name: "api", ...fields });
const withItem = (fields: object) => withSystem({ items: [{ id: "i", name: "Item", ...fields }] });
const withRelation = (fields: object) => ({
  ...withElements({ id: "a", type: "system", name: "a" }, { id: "b", type: "system", name: "b" }),
  relations: [{ id: "r", from: "a", to: "b", ...fields }],
});
const notApplicable = { notApplicable: true };

describe("the JSON Schema and validate accept", () => {
  test("the published example", () => {
    const diagram = JSON.parse(readInRepo("examples/orders/orders.boxspec.json"));
    expect(verdicts(diagram)).toEqual({ validate: true, schema: true });
  });

  test("the smote experiment example", () => {
    const diagram = JSON.parse(readInRepo("examples/smote/smote.boxspec.json"));
    expect(verdicts(diagram)).toEqual({ validate: true, schema: true });
  });

  test.each(["decisions", "shared", "status", "support"])("the %s fixture", (name) => {
    const diagram = JSON.parse(readInRepo(`tests/fixtures/${name}/${name}.boxspec.json`));
    expect(verdicts(diagram)).toEqual({ validate: true, schema: true });
  });

  test.each<[string, object]>([
    ["a diagram without elements", withElements()],
    ["empty lists", withSystem({ items: [], notes: [], requirements: [] })],
    ["text with line breaks and spaces around it", withSystem({ notes: ["\n  a\r\n\nb  "] })],
    ["unusual characters in a line", withSystem({ stack: "\u00a0Go\u2028🚚\t" })],
    ["a known kind in a system and another one in a component", withSystem({ kind: "api", items: [{ id: "c", type: "component", name: "C", kind: "cálculo de frete" }] })],
    ["any content in the visual positions", { ...withElements(), layout: { x: null, "": [1] } }],
    [
      '"not applicable" in every field of an endpoint that allows it',
      withItem({
        type: "endpoint",
        input: notApplicable,
        output: notApplicable,
        errors: notApplicable,
        authentication: notApplicable,
      }),
    ],
    [
      '"not applicable" in every field of a relation that allows it',
      withRelation({ protocol: notApplicable, endpoint: notApplicable, onFailure: notApplicable }),
    ],
    ["a model inside a system", withItem({ type: "model", task: "rank", modelType: "api", version: "1" })],
    [
      '"not applicable" in latency and target cost of a model',
      withItem({ type: "model", latency: notApplicable, targetCost: notApplicable }),
    ],
    ["a training inside a system", withItem({ type: "training", trigger: "nightly", inputData: "clicks", outputArtifact: "ranker" })],
    ["an evaluation inside a system", withItem({ type: "evaluation", metric: "NDCG@10", promotionThreshold: "0.35", evaluationSet: "holdout" })],
    ["a monitoring inside a system", withItem({ type: "monitoring", measures: "data-drift", threshold: "0.1", action: "retrain" })],
    ["an llm inside a system", withItem({ type: "llm", model: "gpt-4.1", parameters: "temperature 0.2" })],
    ['"not applicable" in parameters of an llm', withItem({ type: "llm", parameters: notApplicable })],
    ["a prompt inside a system", withItem({ type: "prompt", version: "3" })],
    ["the text of a prompt, with several lines", withItem({ type: "prompt", text: "You rank offers.\n\nAnswer in JSON." })],
    ["a dataset as a shared resource", withElements({ id: "ds", type: "dataset", name: "offers", schema: [{ name: "id" }], updateFrequency: "hourly", pii: false })],
    ['"not applicable" in update frequency of a dataset', withElements({ id: "ds", type: "dataset", name: "offers", updateFrequency: notApplicable })],
    ["a model registry as a shared resource", withElements({ id: "reg", type: "modelRegistry", name: "models", stages: ["staging"], promotionRule: "holdout" })],
    ["a vector store as a shared resource", withElements({ id: "vs", type: "vectorStore", name: "explanations", embedding: "e5", chunking: "512", topK: "8" })],
    ["a table without an owner", withElements({ id: "t", type: "table", name: "orders", columns: [{ name: "id", type: "string", key: "PK" }] })],
    ["a table source written as a string", withElements({ id: "t", type: "table", name: "orders", source: "bigquery: shop.sales.orders" })],
    [
      "a table owned by a database",
      withElements(
        { id: "db", type: "database", name: "shop-db" },
        {
          id: "t",
          type: "table",
          name: "orders",
          owner: "db",
          columns: [{ name: "id", key: "PK" }],
          source: { kind: "warehouse", location: "bigquery: shop.sales.orders" },
        },
      ),
    ],
    [
      "an experiment drawing with a hypothesis",
      {
        formatVersion: 1,
        name: "Test",
        diagramKind: "experiment",
        elements: [{ id: "h", type: "hypothesis", name: "H", statement: "S", h0: "H0", h1: "H1", minimumEffect: "0.01" }],
      },
    ],
    [
      "inference fields on an endpoint related to a model",
      {
        ...withSystem({
          items: [
            { id: "m", type: "model", name: "ranker" },
            { id: "e", type: "endpoint", name: "POST /score", serving: "online", sla: "80 ms", fallback: "retry" },
          ],
        }),
        relations: [{ id: "r", from: "e", to: "m" }],
      },
    ],
    [
      '"not applicable" in sla and fallback of an inference endpoint',
      {
        ...withSystem({
          items: [
            { id: "m", type: "model", name: "ranker" },
            { id: "e", type: "endpoint", name: "POST /score", serving: "batch", sla: notApplicable, fallback: notApplicable },
          ],
        }),
        relations: [{ id: "r", from: "m", to: "e" }],
      },
    ],
    [
      "a branch arrow on an experiment drawing",
      {
        formatVersion: 1,
        name: "Test",
        diagramKind: "experiment",
        elements: [
          { id: "c", type: "decisionCriterion", name: "C", rule: "AP" },
          { id: "v", type: "variant", name: "V", change: "SMOTE" },
        ],
        relations: [{ id: "yes", from: "c", to: "v", verdict: "confirma", condition: "AUC ≥ 0,85" }],
      },
    ],
  ])("%s", (_, diagram) => {
    expect(verdicts(diagram)).toEqual({ validate: true, schema: true });
  });
});

describe("the JSON Schema and validate reject", () => {
  test.each<[string, object]>([
    ["a missing format version", { name: "Test", elements: [] }],
    ["an unknown format version", { ...withElements(), formatVersion: 2 }],
    ["an unknown diagram kind", { ...withElements(), diagramKind: "pipeline" }],
    ['"not applicable" in the statement of a hypothesis', { formatVersion: 1, name: "Test", diagramKind: "experiment", elements: [{ id: "h", type: "hypothesis", name: "H", statement: notApplicable }] }],
    ["an unknown branch verdict", { formatVersion: 1, name: "Test", diagramKind: "experiment", elements: [{ id: "c", type: "decisionCriterion", name: "C" }, { id: "v", type: "variant", name: "V" }], relations: [{ id: "yes", from: "c", to: "v", verdict: "confirms" }] }],
    ["a branch condition with a line break", { formatVersion: 1, name: "Test", diagramKind: "experiment", elements: [{ id: "c", type: "decisionCriterion", name: "C" }, { id: "v", type: "variant", name: "V" }], relations: [{ id: "yes", from: "c", to: "v", verdict: "confirma", condition: "AUC\n0.85" }] }],
    ["an unknown field in the diagram", { ...withElements(), $schema: "x" }],
    ["an unknown field in a system", withSystem({ stak: "Go" })],
    ["an unknown field in an item", withItem({ type: "component", stack: "Go" })],
    ["an unknown field in a relation", withRelation({ retries: 3 })],
    ["an unknown type", withItem({ type: "endpont" })],
    ["an item outside a system", withElements({ id: "e", type: "endpoint", name: "GET /" })],
    ["a model outside a system", withElements({ id: "m", type: "model", name: "ranker" })],
    ["an unknown field in a model", withItem({ type: "model", framework: "xgboost" })],
    ['"not applicable" in the task of a model', withItem({ type: "model", task: notApplicable })],
    ["an unknown model type", withItem({ type: "model", modelType: "hosted" })],
    ["a training outside a system", withElements({ id: "t", type: "training", name: "fit" })],
    ["an unknown field in a training", withItem({ type: "training", framework: "xgboost" })],
    ['"not applicable" in the trigger of a training', withItem({ type: "training", trigger: notApplicable })],
    ["an unknown monitoring measure", withItem({ type: "monitoring", measures: "latency" })],
    ['"not applicable" in the model of an llm', withItem({ type: "llm", model: notApplicable })],
    ['"not applicable" in the version of a prompt', withItem({ type: "prompt", version: notApplicable })],
    ["a blank text of a prompt", withItem({ type: "prompt", text: " " })],
    ["a dataset inside a system", withItem({ type: "dataset" })],
    ["a table inside a system", withItem({ type: "table" })],
    ["an unknown field in a table", withElements({ id: "t", type: "table", name: "orders", pii: false })],
    ["an unknown column key", withElements({ id: "t", type: "table", name: "orders", columns: [{ name: "id", key: "pk" }] })],
    ['"not applicable" in columns of a table', withElements({ id: "t", type: "table", name: "orders", columns: notApplicable })],
    ["an unknown field in a dataset", withElements({ id: "ds", type: "dataset", name: "offers", framework: "feast" })],
    ['"not applicable" in pii of a dataset', withElements({ id: "ds", type: "dataset", name: "offers", pii: notApplicable })],
    ['"not applicable" in serving of an endpoint', withItem({ type: "endpoint", serving: notApplicable })],
    ["an unknown serving", withItem({ type: "endpoint", serving: "stream" })],
    ["an unknown status", withSystem({ status: "done" })],
    ["a missing name", withElements({ id: "s", type: "system" })],
    ["a kind in an endpoint", withItem({ type: "endpoint", kind: "api" })],
    ["a kind in a relation", withRelation({ kind: "worker" })],
    ["a kind in several lines", withSystem({ kind: "api\nworker" })],
    ["a blank kind", withItem({ type: "component", kind: " " })],
    ['"not applicable" in a kind', withSystem({ kind: notApplicable })],
    ["an owner in a database inside a system", withItem({ type: "database", owner: "s" })],
    ['"not applicable" where the format does not accept it', withSystem({ repository: notApplicable })],
    ['"not applicable" set to false', withSystem({ stack: { notApplicable: false } })],
    ["an endpoint written in a relation", withRelation({ endpoint: "GET /" })],
    ["empty text", withSystem({ notes: [""] })],
    ["blank text", withSystem({ notes: [" \n\t\u00a0\ufeff"] })],
    ["a line break in a scenario", withRelation({ scenarios: ["caso\nresultado"] })],
    ["a line break in a name", withSystem({ name: "api\n## Build" })],
    ["a line break at the end of a name", withSystem({ name: "api\n" })],
  ])("%s", (_, diagram) => {
    expect(verdicts(diagram)).toEqual({ validate: false, schema: false });
  });
});

describe("only validate rejects", () => {
  test.each<[string, object]>([
    ["a repeated id", withElements({ id: "s", type: "system", name: "a" }, { id: "s", type: "system", name: "b" })],
    ["a relation to an unknown id", withRelation({ to: "c" })],
    ["scenarios inside one system", withRelation({ to: "a", scenarios: ["caso: resultado"] })],
    ["an unknown owner", withElements({ id: "q", type: "queue", name: "q", owner: "s" })],
    ["an unknown owner of a model registry", withElements({ id: "reg", type: "modelRegistry", name: "models", owner: "s" })],
    ["an unknown owner of a table", withElements({ id: "t", type: "table", name: "orders", owner: "missing" })],
    ["inference fields on an endpoint with no relation to a model", withItem({ type: "endpoint", serving: "online" })],
    ["an experiment box in an architecture diagram", withElements({ id: "h", type: "hypothesis", name: "H" })],
    [
      "an architecture box in an experiment diagram",
      { formatVersion: 1, name: "Test", diagramKind: "experiment", elements: [{ id: "s", type: "system", name: "api" }] },
    ],
    ["work inside an existing system", withSystem({ status: "existing", items: [{ id: "c", type: "component", name: "C", status: "build" }] })],
    ["a system name without letters or digits", withSystem({ name: "???" })],
  ])("%s", (_, diagram) => {
    expect(verdicts(diagram)).toEqual({ validate: false, schema: true });
  });
});
