import { applyOperations, fileName, isSystem, type Diagram, type Operation, type System } from "../core/index.js";
import type { Point } from "./arrow-path.js";
import { newBoxSize, placing, placingNew, systemToOpen } from "./placement.js";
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
];

/** Where a shape goes: in a system, or in the drawing, with the middle of the new box at a point. */
export interface Place {
  systemId?: string | undefined;
  middle?: Point;
}

type Adding = Extract<Operation, { op: "add" }>;
type NewElement = Adding["element"];

/** What a shape is in a system or, without one, in the drawing. Undefined if it does not go there. */
function elementOf({ id }: Shape, name: string, system: System | undefined): NewElement | undefined {
  switch (id) {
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

/** Such as "Component of shop", or why it cannot be there. */
export function foresee(diagram: Diagram, shape: Shape, systemId: string | undefined): { result: string } | { reason: string } {
  const system = findSystem(diagram, systemId);
  const element = elementOf(shape, shape.name, system);
  const label = SHAPE_NAMES[shape.id];
  if (!element) {
    if (system) return { reason: "A system does not go inside another one. Drop it outside, or select nothing first." };
    const article = /^[AEIO]/.test(label) ? "An" : "A";
    return { reason: `${article} ${label.toLowerCase()} goes inside a system. Drop it on one, or select one first.` };
  }
  if (system) return { result: `${element.kind ? `${label} component` : label} of ${system.name}` };
  if (element.type !== "system") return { result: `New shared ${element.type}` };
  return { result: element.kind ? `New ${label} system` : "New system" };
}

/** The size of what a shape creates in the drawing. */
export function sizeInDrawing(diagram: Diagram, shape: Shape): { width: number; height: number } | undefined {
  const element = elementOf(shape, freeName(diagram, shape.name), undefined);
  return element && newBoxSize(diagram, element);
}

type Creation = { operations: Operation[]; id: string; type: string; name: string } | { reason: string };

/** What creates a box from a shape, as one step to undo. */
export function creating(source: string, diagram: Diagram, shape: Shape, { systemId, middle }: Place): Creation {
  const foreseen = foresee(diagram, shape, systemId);
  if ("reason" in foreseen) return foreseen;
  const name = freeName(diagram, shape.name);
  const element = elementOf(shape, name, findSystem(diagram, systemId))!;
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
  return { operations, id, type: element.type, name };
}

function findSystem(diagram: Diagram, id: string | undefined): System | undefined {
  return diagram.elements.filter(isSystem).find((system) => system.id === id);
}

/** Two systems cannot have the same name, and two boxes with the same one are hard to tell apart. */
function freeName(diagram: Diagram, name: string): string {
  const boxes = diagram.elements.flatMap((element) => [element, ...(isSystem(element) ? (element.items ?? []) : [])]);
  const used = new Set(boxes.map((box) => fileName(box.name)));
  let free = name;
  for (let count = 2; used.has(fileName(free)); count++) free = `${name}-${count}`;
  return free;
}
