import {
  applyOperations,
  fileName,
  isSystem,
  SHAPE_FORMS,
  type Diagram,
  type GenericShape,
  type Operation,
  type System,
  type Target,
} from "../core/index.js";
import type { Point } from "./arrow-path.js";
import { frameAt, NEW_FRAME } from "./frame-box.js";
import { layoutOf } from "./generic-shape.js";
import { newBoxSize, placeAll, placing, placingNew, roundedFrame, systemToOpen } from "./placement.js";
import { SHAPE_NAMES, type ShapeId } from "./shapes.js";

/** What the author can take from the palette. */
export interface Shape {
  id: ShapeId;
  /** What else an author may call it, to find it. */
  words: string;
  /** Until the author types another one. */
  name: string;
}

export const SHAPE_GROUPS: { title: string; shapes: Shape[] }[] = [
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
    ],
  },
  {
    title: "Inside a system",
    shapes: [
      { id: "endpoint", words: "route http get post webhook", name: "GET /path" },
      { id: "tool", words: "function mcp", name: "tool" },
      { id: "component", words: "class module part", name: "component" },
    ],
  },
  {
    title: "Generic",
    shapes: [
      { id: "rectangle", words: "step box process note text", name: "text" },
      { id: "circle", words: "ellipse start end step note text", name: "text" },
      { id: "triangle", words: "step note text", name: "text" },
      { id: "diamond", words: "decision condition if choice rhombus step text", name: "text" },
      { id: "project", words: "frame group container area boundary repository module", name: "project" },
    ],
  },
];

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

type Adding = Extract<Operation, { op: "add" }>;
type NewElement = Adding["element"];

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
    case "endpoint":
    case "tool":
    case "component":
      return system && { type: id, name };
    default:
      return { type: system ? "component" : "system", name, kind: id };
  }
}

/** Whether it goes around the others, and never in one of them. */
export function isProject({ id }: Shape): boolean {
  return id === "project";
}

/** The project whose frame is at a point of the drawing. */
export function projectAt(diagram: Diagram, point: Point): string | undefined {
  return diagram.projects?.length ? frameAt(placeAll(diagram).frames, point) : undefined;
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
    if (system) return { reason: "A system does not go inside another one. Drop it outside, or select nothing first." };
    const article = /^[AEIO]/.test(label) ? "An" : "A";
    return { reason: `${article} ${label.toLowerCase()} goes inside a system. Drop it on one, or select one first.` };
  }
  if (system) return { result: `${element.kind ? `${label} component` : label} of ${system.name}` };
  if (element.type !== "system") return { result: `New shared ${element.type}${inProject}` };
  return { result: `${element.kind ? `New ${label} system` : "New system"}${inProject}` };
}

/** The size of what a shape creates in the drawing. */
export function sizeInDrawing(diagram: Diagram, shape: Shape): { width: number; height: number } | undefined {
  const form = formOf(shape.id);
  if (form) return layoutOf({ shape: form, text: shape.name });
  if (isProject(shape)) return NEW_FRAME;
  const element = elementOf(shape, freeName(diagram, shape.name), undefined);
  return element && newBoxSize(diagram, element);
}

type Creation = { operations: Operation[]; target: BoxTarget; type: string; name: string } | { reason: string };
type BoxTarget = Extract<Target, { kind: "element" | "shape" | "project" }>;

/** What creates a box from a shape, as one step to undo. */
export function creating(source: string, diagram: Diagram, shape: Shape, place: Place): Creation {
  const { systemId, projectId, middle } = place;
  const form = formOf(shape.id);
  if (form) return creatingGeneric(source, diagram, { shape: form, text: shape.name }, place);
  const foreseen = foresee(diagram, shape, place);
  if ("reason" in foreseen) return foreseen;
  if (isProject(shape)) return creatingProject(source, diagram, shape.name, place);
  const name = freeName(diagram, shape.name);
  const system = findSystem(diagram, systemId);
  const element = { ...elementOf(shape, name, system)!, ...(!system && projectId !== undefined && { project: projectId }) };
  const adding: Adding = { op: "add", ...(systemId !== undefined && { parent: systemId }), element };
  const added = applyOperations(source, [adding]);
  if (!added.ok) return { reason: added.messages.join(" ") };
  const { id } = added.selected as { id: string };
  const operations: Operation[] = [adding];
  if (systemId === undefined && middle) {
    const { width, height } = newBoxSize(diagram, element);
    operations.push(...placingNew(diagram, id, { x: middle.x - width / 2, y: middle.y - height / 2 }));
  }
  // What is new must be seen.
  const closed = systemToOpen(diagram, [adding]);
  if (closed) operations.unshift(...placing(diagram, closed.id, { collapsed: false }));
  return { operations, target: { kind: "element", id }, type: element.type, name };
}

/** In the place where it was dropped, on its own, or after what is selected. */
function creatingGeneric(
  source: string,
  diagram: Diagram,
  shape: Pick<GenericShape, "shape" | "text">,
  { after, projectId, middle }: Place,
): Creation {
  const adding: Operation = {
    op: "addShape",
    ...shape,
    ...(after !== undefined && !middle && { from: after }),
    ...(projectId !== undefined && { project: projectId }),
  };
  const added = applyOperations(source, [adding]);
  if (!added.ok) return { reason: added.messages.join(" ") };
  const target = added.selected as BoxTarget;
  const { width, height } = layoutOf(shape);
  const placed = middle ? placingNew(diagram, target.id, { x: middle.x - width / 2, y: middle.y - height / 2 }) : [];
  return { operations: [adding, ...placed], target, type: shape.shape, name: shape.text };
}

/** Where it was dropped, around what is selected or, without a selection, empty. What it covers comes with it. */
function creatingProject(source: string, diagram: Diagram, wanted: string, { wrapped, middle }: Place): Creation {
  const name = freeName(diagram, wanted);
  const adding: Operation = { op: "addProject", name };
  const added = applyOperations(source, [adding]);
  if (!added.ok) return { reason: added.messages.join(" ") };
  const target = added.selected as BoxTarget;
  const operations: Operation[] = [adding];
  if (middle) {
    const { width, height } = NEW_FRAME;
    const frame = { x: middle.x - width / 2, y: middle.y - height / 2, width, height };
    operations.push({ op: "place", layout: { [target.id]: roundedFrame(frame) } });
  } else if (wrapped !== undefined) {
    const kind = diagram.shapes?.some(({ id }) => id === wrapped) ? "shape" : "element";
    operations.push({ op: "set", target: { kind, id: wrapped }, field: "project", value: target.id });
  }
  return { operations, target, type: "project", name };
}

function findSystem(diagram: Diagram, id: string | undefined): System | undefined {
  return diagram.elements.filter(isSystem).find((system) => system.id === id);
}

/** Two systems cannot have the same name, and two boxes with the same one are hard to tell apart. */
function freeName(diagram: Diagram, name: string): string {
  const boxes = diagram.elements.flatMap((element) => [element, ...(isSystem(element) ? (element.items ?? []) : [])]);
  const used = new Set([...boxes, ...(diagram.projects ?? [])].map((box) => fileName(box.name)));
  let free = name;
  for (let count = 2; used.has(fileName(free)); count++) free = `${name}-${count}`;
  return free;
}
