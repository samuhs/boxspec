import { z } from "zod";
import type { Diagram, Relation } from "./diagram.js";
import { fileName } from "./file-name.js";
import { isObject, rewriteJson } from "./json-text.js";
import { parseDiagram, type Problem } from "./parse.js";
import { valueAt, type Path } from "./path.js";
import { isSystem, relationTitle, resolveRelations, type Item } from "./resolved-diagram.js";

const target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("diagram") }),
  z.strictObject({ kind: z.literal("element"), id: z.string() }),
  z.strictObject({ kind: z.literal("relation"), id: z.string() }),
]);

const operation = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("add"),
    /** The id of a system. Without it, the new element is a system or a shared resource. */
    parent: z.string().optional(),
    // The id comes from the name, and each item is an operation of its own, so that it gets one too.
    element: z.looseObject({
      type: z.string(),
      name: z.string(),
      id: z.never().optional(),
      items: z.never().optional(),
    }),
  }),
  z.strictObject({ op: z.literal("connect"), from: z.string(), to: z.string() }),
  z.strictObject({
    op: z.literal("set"),
    target,
    field: z.string(),
    value: z.unknown().refine((value) => value !== undefined),
  }),
  z.strictObject({ op: z.literal("clear"), target, field: z.string() }),
  z.strictObject({ op: z.literal("remove"), target }),
  z.strictObject({
    op: z.literal("place"),
    layout: z.record(z.string(), z.strictObject({ x: z.number(), y: z.number(), collapsed: z.boolean().optional() })),
  }),
]);

/** What an operation changes: the diagram itself, an element with its items, or a relation. */
export type Target = z.infer<typeof target>;

/** One change to a diagram. The canvas never writes JSON by itself. */
export type Operation = z.infer<typeof operation>;

export type EditResult =
  /** `summary` says what was done, with all the values that were written. */
  | { ok: true; source: string; selected?: Target; summary: string }
  /** Why nothing was done. */
  | { ok: false; messages: string[] };

/** Why an operation cannot be done, in words for the author. */
class Refusal extends Error {}

/** The operations in a value that came from outside, or undefined if it is anything else. */
export function readOperations(value: unknown): Operation[] | undefined {
  return z.array(operation).min(1).safeParse(value).data;
}

/** Does all the operations on the text of a diagram, or none if the result would not be a valid diagram. */
export function applyOperations(source: string, operations: Operation[]): EditResult {
  const before = parseDiagram(source);
  if (!before.ok) return { ok: false, messages: describe(source, before.problems) };

  let changed = source;
  let selected: Target | undefined;
  const summaries: string[] = [];
  try {
    for (const next of operations) {
      // As it is in the file, because reading it with the format could change its order.
      const diagram: Diagram = JSON.parse(changed);
      const done = apply(diagram, next);
      changed = rewriteJson(changed, diagram);
      selected = done.selected;
      summaries.push(done.summary);
    }
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, messages: [error.message] };
    throw error;
  }

  const after = parseDiagram(changed);
  if (!after.ok) return { ok: false, messages: describe(changed, after.problems) };
  return { ok: true, source: changed, ...(selected && { selected }), summary: summaries.join(" ") };
}

function apply(diagram: Diagram, operation: Operation): Done {
  switch (operation.op) {
    case "add":
      return add(diagram, operation.element, operation.parent);
    case "connect":
      return connect(diagram, operation.from, operation.to);
    case "set":
      return set(diagram, operation.target, operation.field, operation.value);
    case "clear":
      return clear(diagram, operation.target, operation.field);
    case "remove":
      return remove(diagram, operation.target);
    case "place":
      return place(diagram, operation.layout);
  }
}

type NewElement = Extract<Operation, { op: "add" }>["element"];
type Done = { selected?: Target; summary: string };

function add(diagram: Diagram, { type, name, ...fields }: NewElement, parent: string | undefined): Done {
  const element = { id: newId(diagram, name, type), type, name, ...fields };
  const values = Object.keys(fields).length > 0 ? ` with ${JSON.stringify(fields)}` : "";
  let place = "";
  let list: unknown[] = diagram.elements;
  if (parent !== undefined) {
    const system = findElement(diagram, parent);
    if (system.type !== "system") throw new Refusal(`Only a system has items, and ${label(system)} is not one.`);
    list = system.items ??= [];
    place = ` to ${system.name}`;
  }
  list.push(element); // If the format does not accept it, the final check says why.
  return { selected: { kind: "element", id: element.id }, summary: `Added ${label(element)}${place}${values}.` };
}

function connect(diagram: Diagram, from: string, to: string): Done {
  for (const id of [from, to]) findElement(diagram, id);
  const id = newId(diagram, `${from}-${to}`, "relation");
  (diagram.relations ??= []).push({ id, from, to });
  // With the systems, because this may be all that is left to do it again.
  const title = relationTitle(resolveRelations(diagram).at(-1)!);
  return { selected: { kind: "relation", id }, summary: `Added relation ${title}.` };
}

/** It comes from the name, and stays the same when the name changes. */
function newId(diagram: Diagram, name: string, type: string): string {
  const used = new Set([...allElements(diagram), ...(diagram.relations ?? [])].map(({ id }) => id));
  const base = fileName(name) || type;
  let id = base;
  for (let count = 2; used.has(id); count++) id = `${base}-${count}`;
  return id;
}

/** They hold the diagram together, so they only change through an operation of their own, or never. */
const STRUCTURE = ["formatVersion", "id", "type", "elements", "items", "relations", "layout", "__proto__"];

function set(diagram: Diagram, target: Target, field: string, value: unknown): Done {
  const found = findToChange(diagram, target, field);
  const name = labelOf(diagram, target);
  found[field] = value;
  const shown = typeof value === "string" ? value : JSON.stringify(value);
  const summary = field === "name" ? `Renamed ${name} to ${shown}.` : `Set ${field} of ${name} to ${shown}.`;
  return { selected: target, summary };
}

function clear(diagram: Diagram, target: Target, field: string): Done {
  const found = findToChange(diagram, target, field);
  const summary = `Cleared ${field} of ${labelOf(diagram, target)}.`;
  delete found[field];
  return { selected: target, summary };
}

/** An element goes with all that would point to nothing without it. */
function remove(diagram: Diagram, target: Target): Done {
  if (target.kind === "diagram") throw new Refusal("The diagram itself cannot be removed.");
  const name = labelOf(diagram, target);
  if (target.kind === "relation") {
    findRelation(diagram, target.id);
    diagram.relations = diagram.relations!.filter(({ id }) => id !== target.id);
    return { summary: `Removed ${name}.` };
  }

  const element = findElement(diagram, target.id);
  const items = "items" in element ? (element.items ?? []) : [];
  const gone = new Set([element, ...items].map(({ id }) => id));
  diagram.elements = diagram.elements.filter((other) => other !== element);
  const unowned: string[] = [];
  for (const other of diagram.elements) {
    if (isSystem(other)) {
      if (other.items) other.items = other.items.filter((item) => item !== element);
    } else if (other.owner === element.id) {
      delete other.owner;
      unowned.push(other.name);
    }
  }

  const relations = diagram.relations?.filter(({ from, to }) => !gone.has(from) && !gone.has(to));
  const relationCount = (diagram.relations?.length ?? 0) - (relations?.length ?? 0);
  if (relations) diagram.relations = relations;
  const { layout } = diagram;
  if (layout) diagram.layout = Object.fromEntries(Object.entries(layout).filter(([id]) => !gone.has(id)));

  const parts = [name, ...count(items.length, "item"), ...count(relationCount, "relation")];
  const removed = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : name;
  const cleared = unowned.length > 0 ? ` Cleared the owner of ${unowned.join(", ")}.` : "";
  return { summary: `Removed ${removed}.${cleared}` };
}

/** Nothing for zero. */
function count(amount: number, name: string): string[] {
  return amount === 0 ? [] : [`${amount} ${name}${amount === 1 ? "" : "s"}`];
}

/** Positions to save, by element id. */
export type Places = Extract<Operation, { op: "place" }>["layout"];

/** Without "collapsed", a system stays as it is. */
function place(diagram: Diagram, places: Places): Done {
  const saved = new Map(Object.entries(diagram.layout ?? {}));
  const summaries = Object.entries(places).map(([id, { x, y, collapsed }]) => {
    const name = label(findElement(diagram, id));
    const entry = saved.get(id);
    const placed: Record<string, unknown> = { ...(isObject(entry) ? entry : {}), x, y };
    const wasCollapsed = placed.collapsed === true;
    if (collapsed) placed.collapsed = true;
    if (collapsed === false) delete placed.collapsed;
    saved.set(id, placed);
    if (collapsed === undefined || collapsed === wasCollapsed) return `Moved ${name} to ${x}, ${y}.`;
    return `${collapsed ? "Collapsed" : "Expanded"} ${name}.`;
  });
  diagram.layout = Object.fromEntries(saved);
  return { summary: summaries.length === 1 ? summaries[0]! : `Saved the place of ${summaries.length} boxes.` };
}

type Element = Diagram["elements"][number] | Item;

function allElements(diagram: Diagram): Element[] {
  return diagram.elements.flatMap((element) => [element, ...(isSystem(element) ? (element.items ?? []) : [])]);
}

function findElement(diagram: Diagram, id: string): Element {
  const found = allElements(diagram).find((element) => element.id === id);
  if (!found) throw new Refusal(`No element has the id ${JSON.stringify(id)}. It may have been removed.`);
  return found;
}

function findToChange(diagram: Diagram, target: Target, field: string): Record<string, unknown> {
  if (STRUCTURE.includes(field)) throw new Refusal(`"${field}" cannot be changed here.`);
  if (target.kind === "diagram") return diagram;
  return target.kind === "element" ? findElement(diagram, target.id) : findRelation(diagram, target.id);
}

function findRelation(diagram: Diagram, id: string): Relation {
  const found = diagram.relations?.find((relation) => relation.id === id);
  if (!found) throw new Refusal(`No relation has the id ${JSON.stringify(id)}. It may have been removed.`);
  return found;
}

function labelOf(diagram: Diagram, target: Target): string {
  if (target.kind === "diagram") return "the diagram";
  if (target.kind === "element") return label(findElement(diagram, target.id));
  const { from, to } = findRelation(diagram, target.id);
  return `relation ${findElement(diagram, from).name} -> ${findElement(diagram, to).name}`;
}

function label({ type, name }: { type: string; name: string }): string {
  return `${type} ${name}`;
}

const PLACE = /\b(elements\[(\d+)\](?:\.items\[(\d+)\])?|relations\[(\d+)\])(?:\.(\w+(?:\[\d+\])*(?:\.\w+(?:\[\d+\])*)*))?/g;

/** For whoever sees boxes and not the file: "name of orders-api" instead of "elements[0].name". */
function describe(source: string, problems: Problem[]): string[] {
  let root: unknown;
  try {
    root = JSON.parse(source);
  } catch {
    return problems.map(({ message }) => message);
  }
  const nameAt = (path: Path, type: string) => {
    const name = valueAt(root, [...path, "name"]);
    return typeof name === "string" && name.trim() ? name : `this ${valueAt(root, [...path, "type"]) ?? type}`;
  };
  const inWords = (text: string) =>
    text.replace(PLACE, (_, _place, element?: string, item?: string, relation?: string, field?: string) => {
      const inside = item === undefined ? [] : ["items", Number(item)];
      const path = relation === undefined ? ["elements", Number(element), ...inside] : ["relations", Number(relation)];
      const name = nameAt(path, "relation");
      return field ? `${field} of ${name}` : name;
    });
  return problems.map(({ path, message }) => inWords(path ? `${path}: ${message}` : message));
}
