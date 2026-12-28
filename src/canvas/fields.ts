import {
  BOX_KINDS,
  COLUMN_KEYS,
  TABLE_SOURCE_KINDS,
  DATA_SPLITS,
  DIAGRAM_KINDS,
  MODEL_TYPES,
  MONITORING_MEASURES,
  SERVING_MODES,
  VERDICTS,
  diagramKindOf,
  elementStatus,
  endAt,
  findById,
  flowEndName,
  isArrow,
  isContract,
  isExperimentBox,
  isSystem,
  LINE_SHAPES,
  nameAmong,
  nameOf,
  resolveRelation,
  SHAPE_FORMS,
  shapeName,
  typeOf,
  type Diagram,
  type Identified,
  type Operation,
  type System,
  type Target,
} from "../core/index.js";

/** What can be selected, or the diagram itself, with what the panel says about it. */
export interface Part {
  target: Target;
  type: string;
  /** With both ends, for a relation or flow, and only the start of the text, for a shape. */
  name: string;
  /** Such as "system orders-api". */
  title: string;
  /** Its fields, as they are in the diagram. */
  values: Record<string, unknown>;
  /** The system that an item is in. */
  system?: System;
  /** The box where a relation or flow starts, or the one that a shape comes after. */
  origin?: { id: string; name: string };
}

export const THE_DIAGRAM: Target = { kind: "diagram" };

/** The element, relation, shape, flow or project with the id. */
export function findPart(diagram: Diagram, id: string | undefined): Part | undefined {
  const found = id === undefined ? undefined : findById(diagram, id);
  if (!found) return undefined;
  const { kind, details, system } = found;
  const type = typeOf(found);
  const name = nameOf(diagram, found);
  const origin = originOf(diagram, found);
  return {
    target: { kind, id: details.id },
    type,
    name,
    title: `${type} ${name}`,
    values: details,
    ...(system && { system }),
    ...(origin && { origin }),
  };
}

/**
 * Where an arrow starts, or what a shape comes after: an element or a shape that is before it in the file. Going
 * back from one to the other always ends, also in a loop.
 */
function originOf(diagram: Diagram, found: Identified): Part["origin"] {
  const place = (id: string) => diagram.shapes!.findIndex((other) => other.id === id);
  const { id } = found.details;
  const into = found.kind === "shape" ? diagram.flows?.find(({ from, to }) => to === id && place(from) < place(id)) : undefined;
  const arrow = isArrow(found) ? found.details : into;
  return arrow && { id: arrow.from, name: flowEndName(endAt(diagram, arrow.from)!) };
}

export function partOf(diagram: Diagram, target: Target): Part | undefined {
  if (target.kind !== "diagram") return findPart(diagram, target.id);
  return { target, type: "diagram", name: diagram.name, title: "the diagram", values: diagram };
}

export interface Option {
  /** Undefined clears the field. */
  value: unknown;
  label: string;
  /** Options with the same group are shown together. */
  group?: string;
}

/** How a value is typed. The list of a "rows" has objects, each with its own fields. */
export type Control =
  | { kind: "line"; hint?: string; suggestions?: readonly string[] }
  /** Several lines. */
  | { kind: "text" }
  /** A list with one entry in each line. `split` is what an entry starts with, if that is shown apart from the rest. */
  | { kind: "lines"; hint: string; split?: "code" | "case" }
  /** A list whose entries can have several lines. */
  | { kind: "texts" }
  | { kind: "rows"; columns: FieldSpec[] }
  | { kind: "choice"; options: Option[] }
  /** A table source: a kind, and an optional location. */
  | { kind: "source" }
  /** Yes, no or not said, in one word that a click changes. */
  | { kind: "flag"; words: { yes: string; no: string; unknown: string } }
  /** Nothing to type: it only applies or not. */
  | { kind: "mark"; reason: string }
  /** Why there is nothing to fill in here. */
  | { kind: "closed"; reason: string };

export type FieldSpec = Control & {
  field: string;
  isRequired?: boolean;
  /** Whether the author can say that it does not apply. */
  canBeNotApplicable?: boolean;
  /** In an entry of a list, whether it only takes room when it has something. */
  isAside?: boolean;
};

export const NAME: FieldSpec = { field: "name", kind: "line", isRequired: true };
const NOTES: FieldSpec[] = [
  { field: "notes", kind: "texts" },
  { field: "questions", kind: "texts" },
];
const CUSTOM_FIELDS: FieldSpec = {
  field: "customFields",
  kind: "rows",
  columns: [NAME, { field: "value", kind: "text", isRequired: true }],
};
const REQUIREMENTS: FieldSpec = {
  field: "requirements",
  kind: "rows",
  columns: [NAME, { field: "value", kind: "line", isRequired: true }],
};
const DATA_FIELDS: FieldSpec[] = [
  NAME,
  { field: "type", kind: "line" },
  {
    field: "required",
    kind: "flag",
    words: { yes: "required", no: "optional", unknown: "required?" },
  },
  { field: "note", kind: "line", isAside: true },
];
const INPUT: FieldSpec = { field: "input", kind: "rows", columns: DATA_FIELDS, canBeNotApplicable: true };
const OUTPUT: FieldSpec = { ...INPUT, field: "output" };
const MODEL_INPUT: FieldSpec = { field: "input", kind: "rows", columns: DATA_FIELDS };
const MODEL_OUTPUT: FieldSpec = { ...MODEL_INPUT, field: "output" };
const SCHEMA: FieldSpec = { field: "schema", kind: "rows", columns: DATA_FIELDS };
const COLUMNS: FieldSpec = {
  field: "columns",
  kind: "rows",
  columns: [
    NAME,
    { field: "type", kind: "line" },
    {
      field: "key",
      kind: "choice",
      options: [{ value: undefined, label: "not said" }, ...COLUMN_KEYS.map((value) => ({ value, label: value }))],
    },
  ],
};
/** What the author says that a box is. Any text will do. */
const BOX_KIND: FieldSpec = { field: "kind", kind: "line", hint: "such as worker", suggestions: BOX_KINDS };
const technology = (hint: string): FieldSpec => ({ field: "technology", kind: "line", hint: `such as ${hint}`, canBeNotApplicable: true });

type SectionIcon = "behavior" | "contract" | "general" | "link" | "notes" | "requirements" | "shapes" | "technology";

/** Fields that are about the same, under a title. */
export interface Section {
  title: string;
  icon: SectionIcon;
  fields: FieldSpec[];
}

/**
 * The fields of a part. What it is and does comes first, then what is said about it, and last what everything has.
 * The name is there and not at the start, because the heading of the panel already shows it and F2 changes it.
 */
export function sectionsOf(diagram: Diagram, part: Part): Section[] {
  const section = (title: string, icon: SectionIcon, ...fields: FieldSpec[]): Section => ({ title, icon, fields });
  const notes = section("Notes and questions", "notes", ...NOTES);
  // Only a shared resource has an owner, and an item is in the project of its system.
  const owner = part.system ? [] : [ownerIn(diagram)];
  const project = part.system ? [] : projectIn(diagram);
  const general = (...fields: FieldSpec[]) => section("General", "general", ...fields, CUSTOM_FIELDS);
  const rest = [notes, general(NAME, statusOf(part), ...project)];
  switch (part.type) {
    case "diagram":
      return [
        general(
          { field: "objective", kind: "text" },
          NAME,
          {
            field: "diagramKind",
            kind: "choice",
            options: [
              { value: undefined, label: "architecture, the default" },
              ...DIAGRAM_KINDS.map((value) => ({ value, label: value })),
            ],
          },
          {
            field: "lineShape",
            kind: "choice",
            options: [{ value: undefined, label: "curved, the default" }, ...LINE_SHAPES.map((value) => ({ value, label: value }))],
          },
        ),
        notes,
      ];
    case "system":
      return [
        section(
          "Technology",
          "technology",
          { field: "stack", kind: "line", hint: "such as Python, FastAPI", canBeNotApplicable: true },
          BOX_KIND,
          { field: "repository", kind: "line", hint: "such as orders-api" },
        ),
        section("Requirements", "requirements", REQUIREMENTS),
        ...rest,
      ];
    case "endpoint":
      return [
        section(
          "Contract",
          "contract",
          { field: "protocol", kind: "line", hint: "HTTP, if left empty" },
          INPUT,
          OUTPUT,
          { field: "errors", kind: "lines", split: "code", hint: "such as 404: unknown order", canBeNotApplicable: true },
          { field: "authentication", kind: "line", hint: "such as Bearer JWT", canBeNotApplicable: true },
          {
            field: "serving",
            kind: "choice",
            options: [
              { value: undefined, label: "not said" },
              ...SERVING_MODES.map((value) => ({ value, label: value })),
            ],
          },
          { field: "sla", kind: "line", hint: "such as 80 ms", canBeNotApplicable: true },
          { field: "fallback", kind: "line", hint: "such as return the unranked list", canBeNotApplicable: true },
        ),
        section("Requirements", "requirements", REQUIREMENTS),
        ...rest,
      ];
    case "component":
      return [section("What it does", "behavior", { field: "responsibility", kind: "text" }, BOX_KIND), ...rest];
    case "tool": {
      const description: FieldSpec = { field: "description", kind: "text", canBeNotApplicable: true };
      return [section("Contract", "contract", description, INPUT, OUTPUT), ...rest];
    }
    case "model":
      return [
        section(
          "Model",
          "behavior",
          { field: "task", kind: "line", hint: "such as ranking offers" },
          {
            field: "modelType",
            kind: "choice",
            options: [
              { value: undefined, label: "not said" },
              ...MODEL_TYPES.map((value) => ({ value, label: value === "api" ? "API" : value })),
            ],
          },
          { field: "version", kind: "line", hint: "such as 2026-12-01" },
          MODEL_INPUT,
          MODEL_OUTPUT,
          { field: "latency", kind: "line", hint: "such as 80 ms", canBeNotApplicable: true },
          { field: "targetCost", kind: "line", hint: "such as 0.002 USD", canBeNotApplicable: true },
        ),
        ...rest,
      ];
    case "training":
      return [
        section(
          "Training",
          "behavior",
          { field: "trigger", kind: "line", hint: "such as nightly" },
          { field: "inputData", kind: "line", hint: "such as offers and clicks" },
          { field: "outputArtifact", kind: "line", hint: "such as offer-ranker" },
        ),
        ...rest,
      ];
    case "evaluation":
      return [
        section(
          "Evaluation",
          "behavior",
          { field: "metric", kind: "line", hint: "such as NDCG@10" },
          { field: "promotionThreshold", kind: "line", hint: "such as 0.35" },
          { field: "evaluationSet", kind: "line", hint: "such as offers-holdout-2026-12" },
        ),
        ...rest,
      ];
    case "monitoring":
      return [
        section(
          "Monitoring",
          "behavior",
          {
            field: "measures",
            kind: "choice",
            options: [
              { value: undefined, label: "not said" },
              ...MONITORING_MEASURES.map((value) => ({ value, label: value })),
            ],
          },
          { field: "threshold", kind: "line", hint: "such as 0.1" },
          { field: "action", kind: "line", hint: "such as retrain" },
        ),
        ...rest,
      ];
    case "llm":
      return [
        section(
          "LLM",
          "behavior",
          { field: "model", kind: "line", hint: "such as gpt-4.1" },
          { field: "parameters", kind: "line", hint: "such as temperature 0.2", canBeNotApplicable: true },
        ),
        ...rest,
      ];
    case "prompt":
      return [
        section(
          "Prompt",
          "behavior",
          { field: "version", kind: "line", hint: "such as 3" },
          { field: "text", kind: "text" },
        ),
        ...rest,
      ];
    case "database": {
      const entities: FieldSpec = { field: "entities", kind: "lines", hint: "such as orders" };
      return [section("Data", "technology", technology("PostgreSQL"), entities, ...owner), ...rest];
    }
    case "queue": {
      const topics: FieldSpec = {
        field: "topics",
        kind: "rows",
        columns: [NAME, { field: "fields", kind: "rows", columns: DATA_FIELDS }],
      };
      return [section("Data", "technology", technology("RabbitMQ"), topics, ...owner), ...rest];
    }
    case "dataset":
      return [
        section(
          "Data",
          "technology",
          SCHEMA,
          { field: "updateFrequency", kind: "line", hint: "such as hourly", canBeNotApplicable: true },
          {
            field: "pii",
            kind: "choice",
            options: [
              { value: undefined, label: "not said" },
              { value: true, label: "yes" },
              { value: false, label: "no" },
            ],
          },
          ...owner,
        ),
        ...rest,
      ];
    case "modelRegistry":
      return [
        section(
          "Registry",
          "technology",
          { field: "stages", kind: "lines", hint: "such as staging" },
          { field: "promotionRule", kind: "line", hint: "such as NDCG@10 >= 0.35" },
          ...owner,
        ),
        ...rest,
      ];
    case "vectorStore":
      return [
        section(
          "Vectors",
          "technology",
          { field: "embedding", kind: "line", hint: "such as text-embedding-3-small" },
          { field: "chunking", kind: "line", hint: "such as 512 tokens" },
          { field: "topK", kind: "line", hint: "such as 8" },
          ...owner,
        ),
        ...rest,
      ];
    case "table":
      return [
        section(
          "Data",
          "technology",
          COLUMNS,
          { field: "source", kind: "source" },
          tableOwnerIn(diagram),
        ),
        ...rest,
      ];
    case "hypothesis":
      return [
        section(
          "Hypothesis",
          "behavior",
          { field: "statement", kind: "text" },
          { field: "h0", kind: "line", hint: "the null hypothesis" },
          { field: "h1", kind: "line", hint: "the alternative hypothesis" },
          { field: "minimumEffect", kind: "line", hint: "such as 0.01 AP" },
        ),
        ...rest,
      ];
    case "premises":
      return [
        section("Premises", "behavior", {
          field: "premises",
          kind: "rows",
          columns: [
            { field: "assumption", kind: "line", isRequired: true },
            { field: "check", kind: "line" },
          ],
        }),
        ...rest,
      ];
    case "data":
      return [
        section(
          "Data",
          "technology",
          { field: "source", kind: "line", hint: "such as UCI credit default" },
          { field: "timeWindow", kind: "line", hint: "such as 2005" },
          { field: "analysisUnit", kind: "line", hint: "such as client" },
          { field: "target", kind: "line", hint: "such as default next month" },
          {
            field: "split",
            kind: "choice",
            options: [{ value: undefined, label: "not said" }, ...DATA_SPLITS.map((value) => ({ value, label: value }))],
          },
          { field: "leakageRules", kind: "text" },
        ),
        ...rest,
      ];
    case "baseline":
      return [
        section(
          "Baseline",
          "behavior",
          { field: "current", kind: "line", hint: "what wins today" },
          { field: "reference", kind: "line", hint: "such as AP 0.553" },
        ),
        ...rest,
      ];
    case "variant":
      return [
        section("Variant", "behavior", { field: "change", kind: "line", hint: "the one change against the baseline" }),
        ...rest,
      ];
    case "metric":
      return [
        section(
          "Metrics",
          "behavior",
          { field: "primary", kind: "line", hint: "such as AP" },
          { field: "primaryDirection", kind: "line", hint: "such as higher" },
          {
            field: "primaryOnline",
            kind: "choice",
            options: [
              { value: undefined, label: "not said" },
              { value: true, label: "yes" },
              { value: false, label: "no" },
            ],
          },
          {
            field: "secondary",
            kind: "rows",
            columns: [
              NAME,
              { field: "direction", kind: "line" },
              { field: "online", kind: "flag", words: { yes: "online", no: "offline", unknown: "online?" } },
            ],
          },
          {
            field: "guardrails",
            kind: "rows",
            columns: [
              NAME,
              { field: "direction", kind: "line" },
              { field: "online", kind: "flag", words: { yes: "online", no: "offline", unknown: "online?" } },
            ],
          },
        ),
        ...rest,
      ];
    case "protocol":
      return [
        section(
          "Protocol",
          "behavior",
          { field: "seeds", kind: "line", hint: "such as 42 to 46" },
          { field: "repetitions", kind: "line", hint: "such as 5" },
          { field: "resampling", kind: "line", hint: "such as StratifiedKFold, 5 folds" },
          { field: "confidenceLevel", kind: "line", hint: "such as 95%" },
          { field: "computeBudget", kind: "line", hint: "such as one CPU hour" },
        ),
        ...rest,
      ];
    case "decisionCriterion":
      return [
        section("Decision criterion", "behavior", { field: "rule", kind: "text" }),
        ...rest,
      ];
    case "result":
      return [
        section(
          "Result",
          "behavior",
          { field: "value", kind: "line", hint: "filled after the run" },
          { field: "interval", kind: "line", hint: "such as [0.010, 0.014]" },
          {
            field: "verdict",
            kind: "choice",
            options: [{ value: undefined, label: "not said" }, ...VERDICTS.map((value) => ({ value, label: value }))],
          },
        ),
        ...rest,
      ];
    case "shape": {
      const options = SHAPE_FORMS.map((form) => ({ value: form, label: form }));
      return [
        section(
          "What it says",
          "shapes",
          { field: "text", kind: "text", isRequired: true },
          { field: "shape", kind: "choice", isRequired: true, options },
          ...project,
        ),
      ];
    }
    case "project":
      return [section("General", "general", NAME)];
    case "flow": {
      const shapes = (diagram.shapes ?? []).map((shape): Option => ({ value: shape.id, label: shapeName(shape), group: "Shapes" }));
      const end: Control = { kind: "choice", options: [...shapes, ...endsIn(diagram)] };
      return [
        section(
          "Flow",
          "link",
          { field: "label", kind: "line", hint: "such as yes" },
          { field: "from", ...end, isRequired: true },
          { field: "to", ...end, isRequired: true },
        ),
      ];
    }
    default:
      return [...relationSections(diagram, part), notes, general()];
  }
}

function relationSections(diagram: Diagram, { values }: Part): Section[] {
  const relation = resolveRelation(diagram, values.id as string)!;
  const end: Control = { kind: "choice", options: endsIn(diagram) };
  if (diagramKindOf(diagram) === "experiment") {
    return [
      {
        title: "Branch",
        icon: "link",
        fields: [
          {
            field: "verdict",
            kind: "choice",
            options: [{ value: undefined, label: "not said" }, ...VERDICTS.map((value) => ({ value, label: value }))],
          },
          { field: "condition", kind: "line", hint: "such as AUC ≥ 0,85" },
          { field: "from", ...end, isRequired: true },
          { field: "to", ...end, isRequired: true },
        ],
      },
    ];
  }
  return [
    {
      title: "Contract",
      icon: "contract",
      fields: [
        { field: "protocol", kind: "line", hint: "such as HTTP/JSON", canBeNotApplicable: true },
        {
          field: "sync",
          kind: "choice",
          options: [
            { value: undefined, label: "not said" },
            { value: true, label: "sync, the origin waits for the answer" },
            { value: false, label: "async" },
          ],
        },
      ],
    },
    {
      title: "Behavior",
      icon: "behavior",
      fields: [
        { field: "timeout", kind: "line", hint: "such as 1 s" },
        { field: "onFailure", kind: "line", hint: "such as retry 3 times", canBeNotApplicable: true },
        isContract(relation)
          ? { field: "scenarios", kind: "lines", split: "case", hint: "such as unknown sku: order refused" }
          : {
              field: "scenarios",
              kind: "closed",
              reason: "Only for a relation between systems or with a shared resource. This one stays inside one system.",
            },
      ],
    },
    {
      title: "Ends",
      icon: "link",
      fields: [
        { field: "from", ...end, isRequired: true },
        { field: "to", ...end, isRequired: true },
        relation.to.item?.type === "endpoint"
          ? { field: "endpoint", kind: "closed", reason: "“To” already points to an endpoint." }
          : { field: "endpoint", kind: "mark", reason: "Mark n/a if the destination has no endpoint.", canBeNotApplicable: true },
      ],
    },
  ];
}

function statusOf({ system }: Part): FieldSpec {
  const inherited = system ? `not said (${elementStatus(system)}, as the system)` : "not said (build)";
  const options = ["build", "change", "existing"].map((value): Option => ({ value, label: value }));
  return { field: "status", kind: "choice", options: [{ value: undefined, label: inherited }, ...options] };
}

function ownerIn(diagram: Diagram): FieldSpec {
  const systems = diagram.elements.filter(isSystem).map(({ id, name }): Option => ({ value: id, label: name }));
  return {
    field: "owner",
    kind: "choice",
    options: [{ value: undefined, label: "not defined" }, ...systems],
    canBeNotApplicable: true,
  };
}

/** A table owner is optional and may be any data box, not only a system. */
function tableOwnerIn(diagram: Diagram): FieldSpec {
  const options = diagram.elements.flatMap((element): Option[] => {
    if (isSystem(element)) {
      const items = (element.items ?? [])
        .filter((item) => item.type === "database" || item.type === "queue" || item.type === "component")
        .map(({ id, name }) => ({ value: id, label: name, group: element.name }));
      return [{ value: element.id, label: element.name, group: "Systems" }, ...items];
    }
    if (["database", "queue", "dataset", "modelRegistry", "vectorStore", "table"].includes(element.type)) {
      return [{ value: element.id, label: element.name, group: "Data" }];
    }
    return [];
  });
  return {
    field: "owner",
    kind: "choice",
    options: [{ value: undefined, label: "not defined" }, ...options],
  };
}

/** Nothing to choose while there is no project. */
function projectIn({ projects = [] }: Diagram): FieldSpec[] {
  const options = projects.map((project): Option => ({ value: project.id, label: nameAmong(projects, project) }));
  return options.length > 0 ? [{ field: "project", kind: "choice", options: [{ value: undefined, label: "none" }, ...options] }] : [];
}

/** Everything that a relation can link. */
function endsIn(diagram: Diagram): Option[] {
  return diagram.elements.flatMap((element) => {
    if (!isSystem(element)) {
      return [{ value: element.id, label: element.name, group: isExperimentBox(element) ? "Experiment" : "Shared resources" }];
    }
    const items = (element.items ?? []).map(({ id, name }) => ({ value: id, label: name, group: element.name }));
    return [{ value: element.id, label: `${element.name}, the whole system`, group: element.name }, ...items];
  });
}

/** What a control shows for the value of a field. */
export function shownValue({ kind }: Control, saved: unknown): unknown {
  if (kind === "choice" || kind === "flag" || kind === "mark") return saved;
  if (kind === "source") return shownSource(saved);
  if (kind === "line" || kind === "text") return typeof saved === "string" ? saved : "";
  const list = Array.isArray(saved) ? saved : [];
  return kind === "lines" ? list.join("\n") : list;
}

/** The value of a field for what its control shows, or undefined if nothing was filled in. */
export function typedValue(spec: FieldSpec, shown: unknown, saved: unknown): unknown {
  if (spec.kind === "source") return typedSource(shown);
  return tidy(spec, shown, new Set(textsIn(saved)), Array.isArray(saved) && saved.length === 0);
}

function isTableSource(value: unknown): value is { kind: string; location?: string } {
  return typeof value === "object" && value !== null && "kind" in value;
}

function shownSource(saved: unknown): { kind: string; location: string } {
  if (!isTableSource(saved)) return { kind: "", location: "" };
  return { kind: saved.kind, location: saved.location ?? "" };
}

function typedSource(shown: unknown): { kind: (typeof TABLE_SOURCE_KINDS)[number]; location?: string } | undefined {
  const { kind, location } = shownSource(shown);
  const place = location.trim();
  if (!kind && !place) return undefined;
  const known = TABLE_SOURCE_KINDS.find((one) => one === kind) ?? "other";
  return place ? { kind: known, location: place } : { kind: known };
}

/** What the file already has, in `known`, stays as it is. Spaces around what was typed now are dropped. */
function tidy(spec: FieldSpec, shown: unknown, known: Set<string>, isEmptyList = false): unknown {
  const tidyLine = (text: string) => (known.has(text) ? text : text.trim());
  const listOrNothing = (list: unknown[]) => (list.length > 0 || isEmptyList ? list : undefined);
  const nothing = spec.isRequired ? "" : undefined; // The format says why a required field cannot be empty.
  switch (spec.kind) {
    case "line":
      return tidyLine((shown as string | undefined) ?? "") || nothing;
    case "text":
      return isBlank(shown) ? nothing : shown;
    case "lines":
      return listOrNothing((shown as string).split("\n").filter((line) => !isBlank(line)).map(tidyLine));
    case "texts":
      return listOrNothing((shown as string[]).filter((text) => !isBlank(text)));
    case "rows":
      return listOrNothing(
        ((shown ?? []) as Row[]).flatMap((row) => {
          const cells = spec.columns.map((column) => {
            const cell = row[column.field];
            return [column.field, tidy(column, cell, known, Array.isArray(cell) && cell.length === 0)] as const;
          });
          if (cells.every(([, value]) => isNothing(value))) return [];
          const tidied: Row = { ...row };
          for (const [field, value] of cells) {
            if (value === undefined) delete tidied[field];
            else tidied[field] = value;
          }
          return [tidied];
        }),
      );
    default:
      return shown;
  }
}

/** An entry of a list, with whatever else the file has in it. */
export type Row = Record<string, unknown>;

function isNothing(value: unknown): boolean {
  return value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
}

function isBlank(value: unknown): boolean {
  return value === undefined || (value as string).trim() === "";
}

function textsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(textsIn) : [];
}

/** Where a problem starts, such as "input[0].name of GET /orders: ". */
const PROBLEM_PLACE = /^(\w+(?:\[\d+\]|\.\w+)*)(?=: | of )/;

/** What to say at each control of a field. A problem of another place is told in full at the field. */
export function problemsAt(part: Part, spec: FieldSpec, shown: unknown, messages: string[]): Map<string, string> {
  const paths = pathsOf(spec, spec.field, shown);
  const typedName = spec.field === "name" ? shown : part.values.name;
  const names = [`this ${part.type}`, String(typedName).trim()].map((name) => ` of ${name}: `);
  const problems = new Map<string, string>();
  for (const message of messages) {
    const [path = ""] = PROBLEM_PLACE.exec(message) ?? [];
    const rest = message.slice(path.length);
    const lead = [": ", ...names].find((start) => rest.startsWith(start));
    const isHere = lead !== undefined && paths.includes(path);
    const [place, text] = isHere ? [path, rest.slice(lead.length)] : [spec.field, message];
    problems.set(place, [problems.get(place), text].filter(Boolean).join(" "));
  }
  return problems;
}

/** The controls of a field: itself, or those of each entry of its list. */
function pathsOf(spec: FieldSpec, path: string, shown: unknown): string[] {
  if (spec.kind === "source") return [path, `${path}.kind`, `${path}.location`];
  if (spec.kind !== "rows") return [path];
  return ((shown ?? []) as Row[]).flatMap((row, index) =>
    spec.columns.flatMap((column) => pathsOf(column, `${path}[${index}].${column.field}`, row[column.field])),
  );
}

export function isSameTarget(one: Target, other: Target): boolean {
  return keyOf(one) === keyOf(other);
}

export function keyOf(target: Target): string {
  return target.kind === "diagram" ? target.kind : `${target.kind} ${target.id}`;
}

/** The operation that gives a value to a field, or that leaves it not defined. */
export function saving(target: Target, field: string, value: unknown): Operation {
  return value === undefined ? { op: "clear", target, field } : { op: "set", target, field, value };
}

/** "onFailure" as "On failure". */
export function labelOf(field: string): string {
  const words = wordsOf(field);
  return words[0]!.toUpperCase() + words.slice(1);
}

export function wordsOf(field: string): string {
  return field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
}
