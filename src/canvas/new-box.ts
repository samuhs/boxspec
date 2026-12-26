import {
  diagramKindOf,
  everythingIn,
  fileName,
  idOfNew,
  isExperimentType,
  isSystem,
  SHAPE_FORMS,
  type Adding,
  type Diagram,
  type GenericShape,
  type Operation,
  type System,
} from "../core/index.js";
import type { Point, Size } from "./box.js";
import { joining, type Intent } from "./intent.js";
import { sizeOfNew } from "./placement.js";
import { SHAPE_NAMES, type ShapeId } from "./shapes.js";

/** What the author can take from the palette. */
export interface Shape {
  id: ShapeId;
  /** What else an author may call it, to find it. */
  words: string;
  /** Until the author types another one. */
  name: string;
}

export interface ShapeFamily {
  title: string;
  shapes: Shape[];
}

export interface ShapeGroup {
  title: string;
  shapes: Shape[];
  /** When a group is split by family, each family has its own heading and grid. */
  families?: ShapeFamily[];
}

const ML_FAMILIES: ShapeFamily[] = [
  {
    title: "Data & registry",
    shapes: [
      { id: "dataset", words: "feature store table schema pii", name: "dataset" },
      { id: "modelRegistry", words: "registry versions stages mlflow", name: "modelRegistry" },
      { id: "vectorStore", words: "embedding chunking topk rag", name: "vectorStore" },
    ],
  },
  {
    title: "Model lifecycle",
    shapes: [
      { id: "model", words: "ml machine learning classifier ranker", name: "model" },
      { id: "training", words: "fit pipeline train job", name: "training" },
      { id: "evaluation", words: "metric holdout promote score", name: "evaluation" },
      { id: "monitoring", words: "drift observe watch", name: "monitoring" },
    ],
  },
  {
    title: "GenAI",
    shapes: [
      { id: "llm", words: "language gpt genai tokens", name: "llm" },
      { id: "prompt", words: "template instruction version", name: "prompt" },
    ],
  },
];

const EXPERIMENT_GROUP: ShapeGroup = {
  title: "Experiment",
  shapes: [
    { id: "hypothesis", words: "claim h0 h1 falsifiable", name: "hypothesis" },
    { id: "premises", words: "assumption check", name: "premises" },
    { id: "data", words: "source split leakage target", name: "data" },
    { id: "baseline", words: "current reference", name: "baseline" },
    { id: "variant", words: "change treatment", name: "variant" },
    { id: "metric", words: "primary guardrail score", name: "metric" },
    { id: "protocol", words: "seeds repetitions bootstrap", name: "protocol" },
    { id: "decisionCriterion", words: "rule diamond verdict", name: "decision criterion" },
    { id: "result", words: "value interval outcome", name: "result" },
  ],
};

const GENERIC_GROUP: ShapeGroup = {
  title: "Generic",
  shapes: [
    { id: "rectangle", words: "step box process note text", name: "text" },
    { id: "circle", words: "ellipse start end step note text", name: "text" },
    { id: "triangle", words: "step note text", name: "text" },
    { id: "diamond", words: "decision condition if choice rhombus step text", name: "text" },
    { id: "project", words: "frame group container area boundary repository module", name: "project" },
  ],
};

export const SHAPE_GROUPS: ShapeGroup[] = [
  GENERIC_GROUP,
  {
    title: "Systems",
    shapes: [
      { id: "api", words: "backend http rest service server", name: "api" },
      { id: "worker", words: "backend job cron consumer service", name: "worker" },
      { id: "dag", words: "airflow pipeline workflow etl", name: "dag" },
      { id: "frontend", words: "web app ui page site react", name: "frontend" },
      { id: "agent", words: "ai llm assistant bot", name: "agent" },
      { id: "system", words: "external third party vendor saas service other", name: "system" },
    ],
  },
  {
    title: "Data",
    shapes: [
      { id: "database", words: "db sql table storage postgres mysql mongo redis cache", name: "database" },
      { id: "queue", words: "topic events messages broker stream kafka rabbitmq sqs", name: "queue" },
      { id: "table", words: "grid columns rows dataframe warehouse bigquery", name: "table" },
    ],
  },
  {
    title: "ML / MLOps",
    families: ML_FAMILIES,
    shapes: ML_FAMILIES.flatMap(({ shapes }) => shapes),
  },
  {
    title: "Inside a system",
    shapes: [
      { id: "endpoint", words: "route http get post webhook inference", name: "GET /path" },
      { id: "tool", words: "function mcp", name: "tool" },
      { id: "component", words: "class module part", name: "component" },
    ],
  },
];

/** Generic is first. An experiment drawing then shows Experiment; architecture keeps the other groups. */
export function shapeGroupsOf(diagram: Diagram): ShapeGroup[] {
  return diagramKindOf(diagram) === "experiment" ? [GENERIC_GROUP, EXPERIMENT_GROUP] : SHAPE_GROUPS;
}

/** Whether it only says something, wherever it is, and never becomes a part of a system. */
export function isGeneric({ id }: Shape): boolean {
  return formOf(id) !== undefined;
}

function formOf(id: ShapeId): GenericShape["shape"] | undefined {
  return SHAPE_FORMS.find((form) => form === id);
}

/** Where a shape goes: in a system, or in the drawing, with the middle of the new box at a point. */
export interface Place {
  systemId?: string | undefined;
  /** The box or shape that a generic shape comes after. A flow links them. */
  after?: string | undefined;
  /** The project whose frame it goes in. */
  projectId?: string | undefined;
  /** The box that a new project is for. */
  wrapped?: string | undefined;
  middle?: Point;
}

type NewElement = Adding<"add">["element"];

/** What a shape is in a system or, without one, in the drawing. Undefined if it does not go there. */
function elementOf({ id }: Shape, name: string, system: System | undefined): NewElement | undefined {
  switch (id) {
    case "project":
      return undefined;
    case "system":
      return system ? undefined : { type: id, name };
    case "database":
    case "queue":
      return { type: id, name };
    case "dataset":
    case "modelRegistry":
    case "vectorStore":
    case "table":
      return system ? undefined : { type: id, name };
    case "hypothesis":
    case "premises":
    case "data":
    case "baseline":
    case "variant":
    case "metric":
    case "protocol":
    case "decisionCriterion":
    case "result":
      return system ? undefined : { type: id, name };
    case "endpoint":
    case "tool":
    case "component":
    case "model":
    case "training":
    case "evaluation":
    case "monitoring":
    case "llm":
    case "prompt":
      return system && { type: id, name };
    default:
      return { type: system ? "component" : "system", name, kind: id };
  }
}

/** Whether it goes around the others, and never in one of them. */
export function isProject({ id }: Shape): boolean {
  return id === "project";
}

/** Such as "Component of shop", or why it cannot be there. */
export function foresee(diagram: Diagram, shape: Shape, { systemId, projectId }: Place): { result: string } | { reason: string } {
  const system = findSystem(diagram, systemId);
  const project = diagram.projects?.find(({ id }) => id === projectId);
  const label = SHAPE_NAMES[shape.id];
  if (isProject(shape)) {
    if (project) return { reason: "A project does not go inside another one. Drop it outside." };
    return { result: "New project. It takes the boxes under it that have none" };
  }
  const inProject = project ? ` in ${project.name}` : "";
  if (isGeneric(shape)) return { result: `New ${label.toLowerCase()}${inProject}` };
  const element = elementOf(shape, shape.name, system);
  if (!element) {
    const article = /^[AEIO]/.test(label) ? "An" : "A";
    if (system) {
      if (shape.id === "system") return { reason: "A system does not go inside another one. Drop it outside, or select nothing first." };
      return { reason: `${article} ${label.toLowerCase()} does not go inside a system. Drop it outside, or select nothing first.` };
    }
    return { reason: `${article} ${label.toLowerCase()} goes inside a system. Drop it on one, or select one first.` };
  }
  if (system) return { result: `${element.kind ? `${label} component` : label} of ${system.name}` };
  if (isExperimentType(element.type)) return { result: `New ${label}${inProject}` };
  if (element.type !== "system") return { result: `New shared ${element.type}${inProject}` };
  return { result: `${element.kind ? `New ${label} system` : "New system"}${inProject}` };
}

/** The size of what a shape creates in the drawing. */
export function sizeInDrawing(diagram: Diagram, shape: Shape): Size | undefined {
  const adding = addingOf(diagram, shape, {});
  return adding && sizeOfNew(diagram, adding);
}

/** `type` and `name` are of the new box. */
type Creation = { intent: Intent; type: string; name: string } | { reason: string };

/** What creates a box from a shape: in the place where it was dropped, in a system, or with what is selected. */
export function creating(diagram: Diagram, shape: Shape, place: Place): Creation {
  const foreseen = foresee(diagram, shape, place);
  if ("reason" in foreseen) return foreseen;
  const { systemId, wrapped, middle } = place;
  const adding = addingOf(diagram, shape, place)!;
  if (middle && systemId === undefined) return { intent: { act: "drop", adding, middle }, ...nameOf(adding) };
  const operations: Operation[] = [adding];
  if (adding.op === "addProject" && wrapped !== undefined) operations.push(joining(diagram, wrapped, idOfNew(diagram, adding)));
  return { intent: operations, ...nameOf(adding) };
}

/** Undefined if the shape does not go there. */
function addingOf(diagram: Diagram, shape: Shape, { systemId, after, projectId, middle }: Place): Adding | undefined {
  const form = formOf(shape.id);
  if (form) {
    return {
      op: "addShape",
      shape: form,
      text: shape.name,
      ...(after !== undefined && !middle && { from: after }),
      ...(projectId !== undefined && { project: projectId }),
    };
  }
  const name = freeName(diagram, shape.name);
  if (isProject(shape)) return { op: "addProject", name };
  const system = findSystem(diagram, systemId);
  const element = elementOf(shape, name, system);
  if (!element) return undefined;
  return {
    op: "add",
    ...(systemId !== undefined && { parent: systemId }),
    element: { ...element, ...(!system && projectId !== undefined && { project: projectId }) },
  };
}

function nameOf(adding: Adding): { type: string; name: string } {
  if (adding.op === "addShape") return { type: adding.shape, name: adding.text };
  return adding.op === "add" ? adding.element : { type: "project", name: adding.name };
}

function findSystem(diagram: Diagram, id: string | undefined): System | undefined {
  return diagram.elements.filter(isSystem).find((system) => system.id === id);
}

/** Two systems cannot have the same name, and two boxes with the same one are hard to tell apart. */
function freeName(diagram: Diagram, name: string): string {
  const used = new Set<string>();
  for (const { kind, details } of everythingIn(diagram)) {
    if (kind === "element" || kind === "project") used.add(fileName(details.name));
  }
  let free = name;
  for (let count = 2; used.has(fileName(free)); count++) free = `${name}-${count}`;
  return free;
}
