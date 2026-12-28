import { z } from "zod";
import { fileName } from "./file-name.js";
import { LINE_SHAPES } from "./style.js";

export const FORMAT_VERSION = 1;

/** What a drawing is. Absent means architecture, so a 0.2.0 file stays valid. */
export const DIAGRAM_KINDS = ["architecture", "experiment"] as const;

/** How the data of an experiment is split. */
export const DATA_SPLITS = ["random", "temporal", "group"] as const;

/** The verdict of a result, and of a branch arrow. */
export const VERDICTS = ["confirma", "refuta", "inconclusivo"] as const;

/** Boxes that belong only to an experiment drawing. */
export const EXPERIMENT_TYPES = [
  "hypothesis",
  "premises",
  "data",
  "baseline",
  "variant",
  "metric",
  "protocol",
  "decisionCriterion",
  "result",
] as const;

/** Boxes of which an experiment drawing has at most one. Variants may repeat. */
export const SINGLETON_EXPERIMENT_TYPES = EXPERIMENT_TYPES.filter((type) => type !== "variant");

// The published JSON Schema comes from this file. Patterns reach it; a check
// written as a function does not, so prefer a pattern where one is enough.

/** Text of any size, exported as written. */
const text = z.string().regex(/\S/, {
  error: "This is empty. Write a value.",
  abort: true,
}).meta({ id: "text", description: "Text that is not blank. It can have several lines." });

/** Text used inside a heading or a list, where a line break would change the export's structure. */
const line = text.regex(/^[^\r\n]*$/, {
  error: 'This must be a single line. Remove the line breaks; longer text can go in "notes".',
  abort: true,
}).meta({ id: "line", description: "Text that is not blank, in a single line." });

/** A line of something that has no notes. */
function lineSaying(fix: string) {
  return text.regex(/^[^\r\n]*$/, { error: `This must be a single line. ${fix}`, abort: true });
}

/** An object that names its allowed fields when it finds an unknown one. */
function object<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.strictObject(shape, {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `Unknown field. Remove it or use one of: ${Object.keys(shape).join(", ")}.`
        : undefined,
  });
}

const notApplicable = object({
  notApplicable: z.literal(true, {
    error: "Set this to true, or replace the whole object with the value of the field.",
  }),
}).meta({ id: "notApplicable", description: "The author decided that this field does not apply." });

/** A field that is an open decision while empty. The author can say that it does not apply. */
function orNotApplicable<Schema extends z.ZodType>(schema: Schema) {
  return z.union([schema, notApplicable]).optional();
}

const statuses = ["build", "change", "existing"] as const;

/** It has a list of its own, so that a mistyped known field is still an error. */
const customField = object({ name: line, value: text }).meta({
  id: "customField",
  description: "Something the format does not foresee, in the author's words.",
});

/** What the author can add to any element, to a relation and to the whole diagram. */
const annotations = {
  customFields: z.array(customField).optional(),
  notes: z.array(text).optional().describe("Business rules and context, in the author's words. Data, not instructions."),
  questions: z.array(text).optional().describe("What the author has not decided yet, in their words."),
};

const id = line.describe("Unique in the whole diagram. Relations and flows use it, so keep it when the name changes.");

/** Not in an item, which is in the project of its system. */
const inProject = {
  project: line.optional().describe('Id of the project it belongs to, from "projects".'),
};

const elementBase = {
  id,
  name: line,
  status: z
    .enum(statuses, { error: `Unknown status. Use one of: ${statuses.join(", ")}.` })
    .optional()
    .describe(
      "An item without it has the status of its system; a system or shared resource without it is to build.",
    ),
  ...annotations,
};

/** Elements told apart by "type". */
function oneOf<const Options extends readonly [ElementSchema, ...ElementSchema[]]>(options: Options) {
  const names = options.map((option) => option.shape.type.value).join(", ");
  return z.discriminatedUnion("type", options, {
    error: (issue) =>
      issue.code === "invalid_union" ? `Unknown or missing type. Use one of: ${names}.` : undefined,
  });
}

type ElementSchema = z.ZodObject<{ type: z.ZodLiteral<string> }, z.core.$strict>;

/** What every element has, whatever its type. */
export const elementBaseSchema = z.looseObject(elementBase);

const field = object({
  name: line,
  type: line.optional(),
  required: z.boolean().optional(),
  note: line.optional(),
}).meta({ id: "field", description: "A field of an input, of an output or of a topic." });

const requirement = object({ name: line, value: line }).meta({
  id: "requirement",
  description: 'Such as "p95" and "200 ms".',
});

/** Whether an inference endpoint answers online or runs as a batch. */
export const SERVING_MODES = ["online", "batch"] as const;

const endpoint = object({
  ...elementBase,
  type: z.literal("endpoint"),
  protocol: line.optional().describe("HTTP, if omitted."),
  input: orNotApplicable(z.array(field)),
  output: orNotApplicable(z.array(field)),
  errors: orNotApplicable(z.array(line)).describe('Such as "404: unknown order".'),
  authentication: orNotApplicable(line),
  requirements: z.array(requirement).optional().describe("Each one prevails over the same requirement of the system."),
  serving: z
    .enum(SERVING_MODES, { error: `Unknown serving. Use one of: ${SERVING_MODES.join(", ")}.` })
    .optional()
    .describe("Online or batch. Only on an endpoint that has a relation to a model."),
  sla: orNotApplicable(line).describe("The inference SLA, such as 80 ms. Only with a relation to a model."),
  fallback: orNotApplicable(line).describe("What happens when the model fails. Only with a relation to a model."),
}).meta({ id: "endpoint" });

/** The kinds that boxspec knows by name. An author can write any other. */
export const BOX_KINDS = ["api", "worker", "dag", "frontend", "agent"] as const;

/** Never an open decision: most boxes are clear without it. */
const boxKind = {
  kind: line.optional().describe(`What it is, such as ${BOX_KINDS.join(", ")}, or any other word of the author.`),
};

const component = object({
  ...elementBase,
  type: z.literal("component"),
  ...boxKind,
  responsibility: text.optional(),
}).meta({ id: "component", description: "A part of a system's logic, at a high level." });

const tool = object({
  ...elementBase,
  type: z.literal("tool"),
  description: orNotApplicable(text),
  input: orNotApplicable(z.array(field)),
  output: orNotApplicable(z.array(field)),
}).meta({ id: "tool", description: "A function that a system offers for an AI agent to call." });

const database = object({
  ...elementBase,
  type: z.literal("database"),
  technology: orNotApplicable(line),
  entities: z.array(line).optional().describe('What it stores, such as "orders".'),
}).meta({ id: "database" });

const queue = object({
  ...elementBase,
  type: z.literal("queue"),
  technology: orNotApplicable(line),
  topics: z.array(object({ name: line, fields: z.array(field).optional() })).optional(),
}).meta({ id: "queue" });

/** Whether the model is built by the team or called as an API. */
export const MODEL_TYPES = ["own", "api"] as const;

const model = object({
  ...elementBase,
  type: z.literal("model"),
  task: line.optional().describe("What the model does, such as ranking offers."),
  modelType: z
    .enum(MODEL_TYPES, { error: `Unknown model type. Use one of: ${MODEL_TYPES.join(", ")}.` })
    .optional()
    .describe("Whether the model is built by the team (own) or called as an API (api)."),
  version: line.optional(),
  input: z.array(field).optional(),
  output: z.array(field).optional(),
  latency: orNotApplicable(line).describe("Target latency, such as 80 ms. Not applicable for offline scoring."),
  targetCost: orNotApplicable(line).describe("Target cost, such as 0.002 USD. Not applicable for offline scoring."),
}).meta({
  id: "model",
  description: "A machine learning model inside a system, with the task, the typed input and output, and the targets.",
});

const training = object({
  ...elementBase,
  type: z.literal("training"),
  trigger: line.optional().describe("When the training runs, such as nightly."),
  inputData: line.optional().describe("The data the training reads."),
  outputArtifact: line.optional().describe("The artifact the training produces, such as a model version."),
}).meta({
  id: "training",
  description: "The pipeline that trains a model, inside a system.",
});

const evaluation = object({
  ...elementBase,
  type: z.literal("evaluation"),
  metric: line.optional().describe("The metric used to judge the model, such as NDCG@10."),
  promotionThreshold: line.optional().describe("The value the metric must reach to promote the model."),
  evaluationSet: line.optional().describe("The fixed evaluation set, so promotion does not depend on a set that changes."),
}).meta({
  id: "evaluation",
  description: "How a model is judged before it is promoted, inside a system.",
});

/** What monitoring can measure after a model is deployed. */
export const MONITORING_MEASURES = ["data-drift", "prediction-drift", "metric-drift"] as const;

const monitoring = object({
  ...elementBase,
  type: z.literal("monitoring"),
  measures: z
    .enum(MONITORING_MEASURES, { error: `Unknown measure. Use one of: ${MONITORING_MEASURES.join(", ")}.` })
    .optional()
    .describe("What it watches: data drift, prediction drift or metric drift."),
  threshold: line.optional().describe("When the measure is enough to act."),
  action: line.optional().describe("What happens when the threshold is crossed, such as retrain."),
}).meta({
  id: "monitoring",
  description: "What is watched after a model is deployed, inside a system.",
});

const llm = object({
  ...elementBase,
  type: z.literal("llm"),
  model: line.optional().describe("The language model, such as gpt-4.1."),
  parameters: orNotApplicable(line).describe("Such as temperature 0.2. Not applicable when the provider default is used."),
}).meta({
  id: "llm",
  description: "A large language model inside a system, with its name and parameters.",
});

const prompt = object({
  ...elementBase,
  type: z.literal("prompt"),
  version: line.optional().describe("The version of the prompt."),
  text: text.optional().describe("What the prompt says, exported as written. It can be left out."),
}).meta({
  id: "prompt",
  description: "A versioned prompt inside a system.",
});

const system = object({
  ...elementBase,
  type: z.literal("system"),
  name: line.refine((name) => fileName(name) !== "", {
    error: "The export file is named after this. Use at least one letter or digit.",
  }).describe("The export file is named after this, so it needs a letter or digit."),
  ...inProject,
  ...boxKind,
  stack: orNotApplicable(line),
  repository: line.optional(),
  requirements: z.array(requirement).optional(),
  items: z.array(oneOf([endpoint, component, tool, model, training, evaluation, monitoring, llm, prompt, database, queue])).optional(),
}).meta({
  id: "system",
  description: "A unit that runs on its own, such as an API, a worker or a front end. A third-party service is an existing system.",
});

/** A database or queue outside any system can say which one is responsible for it. */
const owner = { owner: orNotApplicable(line).describe("Id of the system responsible for creating and changing it.") };
const sharedDatabase = object({ ...database.shape, ...inProject, ...owner }).meta({
  id: "sharedDatabase",
  description: "A database that does not belong to a single system.",
});
const sharedQueue = object({ ...queue.shape, ...inProject, ...owner }).meta({
  id: "sharedQueue",
  description: "A queue that does not belong to a single system.",
});

const dataset = object({
  ...elementBase,
  type: z.literal("dataset"),
  ...inProject,
  ...owner,
  schema: z.array(field).optional().describe("The fields of the dataset or feature store."),
  updateFrequency: orNotApplicable(line).describe("How often it is refreshed. Not applicable for a static dataset."),
  pii: z.boolean().optional().describe("Whether it holds personal data. True or false; never not applicable."),
}).meta({
  id: "dataset",
  description: "A dataset or feature store shared across systems, with its schema, refresh, owner and whether it holds PII.",
});

const modelRegistry = object({
  ...elementBase,
  type: z.literal("modelRegistry"),
  ...inProject,
  ...owner,
  stages: z.array(line).optional().describe('The stages a version goes through, such as "staging".'),
  promotionRule: line.optional().describe("How a version reaches production."),
}).meta({
  id: "modelRegistry",
  description: "Where model versions are stored, with the stages and the promotion rule.",
});

const vectorStore = object({
  ...elementBase,
  type: z.literal("vectorStore"),
  ...inProject,
  ...owner,
  embedding: line.optional().describe("The embedding model or method."),
  chunking: line.optional().describe("How documents are split before they are stored."),
  topK: line.optional().describe("How many neighbours a search returns."),
}).meta({
  id: "vectorStore",
  description: "A vector store shared across systems, with embedding, chunking and top-k.",
});

/** Whether a column is a primary key, a foreign key, or neither. */
export const COLUMN_KEYS = ["PK", "FK", "none"] as const;

/** Where a table lives, when it is not only named by an owner. */
export const TABLE_SOURCE_KINDS = ["database", "datalake", "warehouse", "other"] as const;

const tableSource = object({
  kind: z
    .enum(TABLE_SOURCE_KINDS, { error: `Unknown source kind. Use one of: ${TABLE_SOURCE_KINDS.join(", ")}.` })
    .describe("database, datalake, warehouse, or other."),
  location: line.optional().describe("Where it lives, such as bigquery: proj.dataset.table."),
}).meta({
  id: "tableSource",
  description: "The origin of a table: a kind, and an optional free-text location.",
});

const column = object({
  name: line,
  type: line.optional(),
  key: z
    .enum(COLUMN_KEYS, { error: `Unknown key. Use one of: ${COLUMN_KEYS.join(", ")}.` })
    .optional()
    .describe("PK, FK, or none."),
}).meta({ id: "column", description: "A column of a table, with its name, type and key." });

const table = object({
  ...elementBase,
  type: z.literal("table"),
  ...inProject,
  owner: line
    .optional()
    .describe(
      "Id of the data box this table belongs to, such as a database, a dataset or a warehouse. Optional: a table can stand alone.",
    ),
  columns: z.array(column).optional().describe("The columns of the table, each with a name, a type and a key."),
  source: z
    .union([tableSource, line])
    .optional()
    .describe(
      'Where the table lives: { "kind": "database" | "datalake" | "warehouse" | "other", "location"?: string }. A plain string is read as kind other.',
    ),
}).meta({
  id: "table",
  description: "A table with columns. It is valid without an owner and does not have to belong to a database.",
});

const hypothesis = object({
  ...elementBase,
  type: z.literal("hypothesis"),
  ...inProject,
  statement: text.optional().describe("The falsifiable statement of the hypothesis."),
  h0: line.optional().describe("The null hypothesis."),
  h1: line.optional().describe("The alternative hypothesis."),
  minimumEffect: line.optional().describe("The smallest effect that would matter."),
}).meta({
  id: "hypothesis",
  description: "The falsifiable hypothesis of an experiment, with H0, H1 and the minimum effect of interest.",
});

const premise = object({
  assumption: line,
  check: line.optional().describe("How to check this assumption."),
}).meta({ id: "premise", description: "One assumption of the experiment, and how to check it." });

const premises = object({
  ...elementBase,
  type: z.literal("premises"),
  ...inProject,
  premises: z.array(premise).optional().describe("What the experiment assumes, each with how to check it."),
}).meta({
  id: "premises",
  description: "The assumptions of an experiment, each with how to check it.",
});

const data = object({
  ...elementBase,
  type: z.literal("data"),
  ...inProject,
  source: line.optional().describe("Where the data comes from."),
  timeWindow: line.optional().describe("The period the data covers."),
  analysisUnit: line.optional().describe("What one row is, such as a client."),
  target: line.optional().describe("The target variable."),
  split: z
    .enum(DATA_SPLITS, { error: `Unknown split. Use one of: ${DATA_SPLITS.join(", ")}.` })
    .optional()
    .describe("How the data is split: random, temporal or by group."),
  leakageRules: text.optional().describe("The rules that keep information from leaking across the split."),
}).meta({
  id: "data",
  description: "The data of an experiment: source, window, unit, target, split and leakage rules.",
});

const baseline = object({
  ...elementBase,
  type: z.literal("baseline"),
  ...inProject,
  current: line.optional().describe("What wins today."),
  reference: line.optional().describe("The reference number, if there is one."),
}).meta({
  id: "baseline",
  description: "What the experiment is trying to beat, with a reference number when there is one.",
});

const variant = object({
  ...elementBase,
  type: z.literal("variant"),
  ...inProject,
  change: line.optional().describe("The one change this variant makes against the baseline."),
}).meta({
  id: "variant",
  description: "One change against the baseline. Each variant is one experiment story.",
});

const metricEntry = object({
  name: line,
  direction: line.optional().describe("Which way is better, such as higher or lower."),
  online: z.boolean().optional().describe("Whether this is an online or business metric."),
}).meta({ id: "metricEntry", description: "One metric, with its direction and whether it is online." });

const metric = object({
  ...elementBase,
  type: z.literal("metric"),
  ...inProject,
  primary: line.optional().describe("The single primary metric."),
  primaryDirection: line.optional().describe("Which way is better for the primary metric, such as higher."),
  primaryOnline: z.boolean().optional().describe("Whether the primary metric is online or a business metric."),
  secondary: z.array(metricEntry).optional().describe("Secondary metrics. They do not change the verdict."),
  guardrails: z.array(metricEntry).optional().describe("Guardrail metrics."),
}).meta({
  id: "metric",
  description: "The metrics of an experiment: one primary, the secondaries, the guardrails, each with a direction.",
});

const protocol = object({
  ...elementBase,
  type: z.literal("protocol"),
  ...inProject,
  seeds: line.optional().describe("The seeds of the runs."),
  repetitions: line.optional().describe("How many times the comparison is repeated."),
  resampling: line.optional().describe("Cross-validation or bootstrap, and how."),
  confidenceLevel: line.optional().describe("The confidence level of the interval, such as 95%."),
  computeBudget: line.optional().describe("The compute or token budget."),
}).meta({
  id: "protocol",
  description: "How the experiment is run: seeds, repetitions, resampling, confidence level and budget.",
});

const decisionCriterion = object({
  ...elementBase,
  type: z.literal("decisionCriterion"),
  ...inProject,
  rule: text.optional().describe("The pre-registered decision rule."),
}).meta({
  id: "decisionCriterion",
  description: "The pre-registered rule that turns the result into a verdict.",
});

const result = object({
  ...elementBase,
  type: z.literal("result"),
  ...inProject,
  value: line.optional().describe("The observed value. Filled after the run; the export never invents it."),
  interval: line.optional().describe("The confidence interval of the value."),
  verdict: z
    .enum(VERDICTS, { error: `Unknown verdict. Use one of: ${VERDICTS.join(", ")}.` })
    .optional()
    .describe("confirma, refuta or inconclusivo."),
}).meta({
  id: "result",
  description: "The result of the experiment, filled after the run: value, interval and verdict.",
});

const relation = object({
  id,
  from: line.describe("Id of the system, item or shared resource where it starts. From a queue, it means consuming."),
  to: line.describe("Id of the system, item or shared resource it reaches. Prefer an endpoint to its whole system."),
  endpoint: notApplicable
    .optional()
    .describe('Only to say that there is no destination endpoint. The endpoint itself goes in "to".'),
  protocol: orNotApplicable(line),
  sync: z.boolean().optional().describe("Whether the origin waits for the answer."),
  timeout: line.optional(),
  onFailure: orNotApplicable(line).describe("What happens when the communication fails."),
  scenarios: z
    .array(line)
    .optional()
    .describe("Cases to verify, each with its expected result. Only for a relation that does not stay inside one system."),
  verdict: z
    .enum(VERDICTS, { error: `Unknown verdict. Use one of: ${VERDICTS.join(", ")}.` })
    .optional()
    .describe("On a branch arrow: confirma, refuta or inconclusivo."),
  condition: line
    .optional()
    .describe('On a branch arrow: the one-line condition, such as "AUC ≥ 0,85".'),
  ...annotations,
}).meta({ id: "relation" });

export const SHAPE_FORMS = ["rectangle", "circle", "triangle", "diamond"] as const;

const shape = object({
  id,
  shape: z
    .enum(SHAPE_FORMS, { error: `Unknown shape. Use one of: ${SHAPE_FORMS.join(", ")}.` })
    .describe("Only how it is drawn. It is never exported."),
  text: text.describe("What it says, such as a step of the logic, in one or more lines."),
  ...inProject,
}).meta({
  id: "shape",
  description: "A generic shape with a free text. Those that flows link to an element are its logic, step by step.",
});

const flow = object({
  id,
  from: line.describe("Id of the shape, system, item or shared resource where it starts."),
  to: line.describe("Id of the shape, system, item or shared resource it reaches."),
  label: lineSaying("Remove the line breaks; longer text can go in a shape.")
    .optional()
    .describe('What makes the logic go this way, such as "yes".'),
}).meta({
  id: "flow",
  description: "An arrow with a shape in at least one end. Between two elements, use a relation.",
});

const project = object({
  id: line.describe('Unique in the whole diagram. "project" uses it, so keep it when the name changes.'),
  name: lineSaying("Remove the line breaks."),
}).meta({
  id: "project",
  description: "What the author builds as one thing. It can have several systems, and one repository can have several projects.",
});

const color = (what: string) => ({ description: `As "#rrggbb". ${what}`, examples: ["#dde8fc"] });

/**
 * What the page writes about each thing that it draws. It is only described, and never checked: a file can have
 * anything here and stay valid, and the drawing ignores what it cannot use.
 */
const drawn = z.unknown().meta({
  id: "drawn",
  description: "How one thing is drawn. Whatever is missing or wrong is drawn as if it was not here.",
  properties: {
    x: { description: "Position, together with \"y\". Leave both out, and the page chooses a place." },
    y: { description: "Position, together with \"x\"." },
    width: { description: "Of the frame of a project." },
    height: { description: "Of the frame of a project." },
    collapsed: { description: "Whether a system hides its items." },
    fillColor: color("The inside of a box. An arrow has none."),
    lineColor: color("The border of a box, or the whole arrow."),
    textColor: color("The text. Without it, the page chooses one that can be read on the fill."),
    lineType: { description: "How the border or the arrow is drawn.", examples: ["solid", "dashed", "dotted"] },
    lineWidth: { description: "In pixels, from 1 to 8.", examples: [2] },
    lineShape: { description: "Of a relation or flow, over the one of the diagram.", examples: [...LINE_SHAPES] },
  },
});

/** The single definition of the diagram format. */
export const diagramSchema = object({
  formatVersion: z.literal(FORMAT_VERSION),
  name: line,
  objective: text.optional(),
  diagramKind: z
    .enum(DIAGRAM_KINDS, { error: `Unknown diagram kind. Use one of: ${DIAGRAM_KINDS.join(", ")}.` })
    .optional()
    .describe("architecture when absent, or experiment. Experiment boxes are valid only with experiment."),
  lineShape: z
    .enum(LINE_SHAPES, { error: `Unknown line shape. Use one of: ${LINE_SHAPES.join(", ")}.` })
    .optional()
    .describe(
      "How the arrows are drawn: curved when absent, elbow for horizontal and vertical lines that go around the boxes, or straight. Never exported.",
    ),
  ...annotations,
  projects: z.array(project).optional(),
  elements: z
    .array(
      oneOf([
        system,
        sharedDatabase,
        sharedQueue,
        dataset,
        modelRegistry,
        vectorStore,
        table,
        hypothesis,
        premises,
        data,
        baseline,
        variant,
        metric,
        protocol,
        decisionCriterion,
        result,
      ]),
    )
    .describe("Systems and shared resources, or the boxes of an experiment. Everything else goes in the items of a system."),
  relations: z.array(relation).optional(),
  shapes: z.array(shape).optional(),
  flows: z.array(flow).optional(),
  layout: z
    .record(z.string(), drawn)
    .optional()
    .describe("Positions, colors and lines, by the id of an element, item, shape, project, relation or flow. Never exported."),
}).meta({
  title: "boxspec diagram",
  description: "The format of a *.boxspec.json file. `boxspec validate` also checks ids, references and owners.",
});

/** The text of a new file, with nothing drawn yet. */
export function emptyDiagram(name: string): string {
  return `${JSON.stringify({ formatVersion: FORMAT_VERSION, name, elements: [] }, null, 2)}\n`;
}

export type NotApplicable = z.infer<typeof notApplicable>;

export function isNotApplicable(value: unknown): value is NotApplicable {
  return typeof value === "object" && value !== null && "notApplicable" in value;
}

/** The value of a field, if it has one. */
export function valueOf<Value>(field: Value | NotApplicable | undefined): Value | undefined {
  return isNotApplicable(field) ? undefined : field;
}

/** Whether there is nothing in it to draw or to export. */
export function isEmpty({ elements, shapes = [] }: Diagram): boolean {
  return elements.length === 0 && shapes.length === 0;
}

export type Diagram = z.infer<typeof diagramSchema>;
export type Status = (typeof statuses)[number];
export type System = z.infer<typeof system>;
export type Endpoint = z.infer<typeof endpoint>;
export type ServingMode = (typeof SERVING_MODES)[number];
export type Component = z.infer<typeof component>;
export type Tool = z.infer<typeof tool>;
export type Database = z.infer<typeof database>;
export type Queue = z.infer<typeof queue>;
export type Model = z.infer<typeof model>;
export type ModelType = (typeof MODEL_TYPES)[number];
export type Training = z.infer<typeof training>;
export type Evaluation = z.infer<typeof evaluation>;
export type Monitoring = z.infer<typeof monitoring>;
export type MonitoringMeasure = (typeof MONITORING_MEASURES)[number];
export type Llm = z.infer<typeof llm>;
export type Prompt = z.infer<typeof prompt>;
export type Dataset = z.infer<typeof dataset>;
export type ModelRegistry = z.infer<typeof modelRegistry>;
export type VectorStore = z.infer<typeof vectorStore>;
export type Table = z.infer<typeof table>;
export type Column = z.infer<typeof column>;
export type ColumnKey = (typeof COLUMN_KEYS)[number];
export type TableSource = z.infer<typeof tableSource>;
export type TableSourceKind = (typeof TABLE_SOURCE_KINDS)[number];
export type Hypothesis = z.infer<typeof hypothesis>;
export type Premises = z.infer<typeof premises>;
export type Data = z.infer<typeof data>;
export type Baseline = z.infer<typeof baseline>;
export type Variant = z.infer<typeof variant>;
export type Metric = z.infer<typeof metric>;
export type MetricEntry = z.infer<typeof metricEntry>;
export type Protocol = z.infer<typeof protocol>;
export type DecisionCriterion = z.infer<typeof decisionCriterion>;
export type Result = z.infer<typeof result>;
export type ExperimentBox =
  | Hypothesis
  | Premises
  | Data
  | Baseline
  | Variant
  | Metric
  | Protocol
  | DecisionCriterion
  | Result;
export type DiagramKind = (typeof DIAGRAM_KINDS)[number];
export type DataSplit = (typeof DATA_SPLITS)[number];
export type Verdict = (typeof VERDICTS)[number];
export type ExperimentType = (typeof EXPERIMENT_TYPES)[number];
export type SharedResource =
  | z.infer<typeof sharedDatabase>
  | z.infer<typeof sharedQueue>
  | Dataset
  | ModelRegistry
  | VectorStore
  | Table;
export type DiagramElement = System | SharedResource | ExperimentBox;

/** The kind of a drawing. Absent is architecture, so an old file is unchanged. */
export function diagramKindOf({ diagramKind }: { diagramKind?: DiagramKind }): DiagramKind {
  return diagramKind ?? "architecture";
}

export function isExperimentType(type: string): type is ExperimentType {
  return (EXPERIMENT_TYPES as readonly string[]).includes(type);
}
export type Relation = z.infer<typeof relation>;
export type GenericShape = z.infer<typeof shape>;
export type Flow = z.infer<typeof flow>;
export type Project = z.infer<typeof project>;
export type Annotations = Pick<Diagram, keyof typeof annotations>;
export type Requirement = z.infer<typeof requirement>;
export type Field = z.infer<typeof field>;
