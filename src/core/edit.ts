import { z } from "zod";
import type { Diagram, GenericShape, Project, System } from "./diagram.js";
import { fileName } from "./file-name.js";
import { endAt, everythingIn, findById, isArrow, KIND_OF, nameOf, typeOf, type Identified } from "./identified.js";
import { rewriteJson } from "./json-text.js";
import { entryOf } from "./layout.js";
import { parseDiagram, type Problem } from "./parse.js";
import { valueAt, type Path } from "./path.js";
import { readStyleValue, STYLE_FIELDS, whyNotFor, type StyleField } from "./style.js";
import { isShape, isSystem, projectOf } from "./resolved-diagram.js";
import { shorten } from "./text.js";

const target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("diagram") }),
  z.strictObject({ kind: z.literal("element"), id: z.string() }),
  z.strictObject({ kind: z.literal("relation"), id: z.string() }),
  z.strictObject({ kind: z.literal("shape"), id: z.string() }),
  z.strictObject({ kind: z.literal("flow"), id: z.string() }),
  z.strictObject({ kind: z.literal("project"), id: z.string() }),
]);

/** A color can be written as the author does it. Null takes the value out, back to how it is drawn without one. */
const styleChange = z.strictObject({
  fillColor: z.string().nullable().optional(),
  lineColor: z.string().nullable().optional(),
  textColor: z.string().nullable().optional(),
  lineType: z.string().nullable().optional(),
  lineWidth: z.number().nullable().optional(),
  lineShape: z.string().nullable().optional(),
} satisfies Record<StyleField, z.ZodType>);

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
  z.strictObject({
    op: z.literal("addShape"),
    /** Such as "circle". */
    shape: z.string(),
    text: z.string(),
    /** The id of the box or shape that it comes after, if a flow links them. */
    from: z.string().optional(),
    /** The id of its project. Without it, a shape is in the one of what it comes after. */
    project: z.string().optional(),
  }),
  z.strictObject({ op: z.literal("addProject"), name: z.string() }),
  /** Creates a flow if one of the ends is a shape, and a relation if not. */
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
    layout: z.record(
      z.string(),
      z.strictObject({
        x: z.number(),
        y: z.number(),
        collapsed: z.boolean().optional(),
        /** For the frame of a project. The page gives the other boxes the size of what is in them. */
        width: z.number().optional(),
        height: z.number().optional(),
      }),
    ),
  }),
  z.strictObject({ op: z.literal("style"), target, style: styleChange }),
]);

/** For whoever has to say to an agent what it can ask for. */
export const operationsSchema = z.array(operation).min(1);

/** What an operation changes: the diagram itself, an element with its items, a relation, a shape, a flow or a project. */
export type Target = z.infer<typeof target>;

/** One change to a diagram. The canvas never writes JSON by itself. */
export type Operation = z.infer<typeof operation>;

/** An element, a relation, a shape, a flow or a project that an operation creates. */
export type CreatedTarget = Exclude<Target, { kind: "diagram" }>;

export type EditResult =
  /**
   * `created` has one entry for each operation that creates, in their order. The flow that comes with a shape is
   * part of the shape. `selected` is what the last operation was about, if that is still there and is not a place.
   * `summary` says what was done, with all the values that were written.
   */
  | { ok: true; source: string; created: CreatedTarget[]; selected?: Target; summary: string }
  /** Why nothing was done. */
  | { ok: false; messages: string[] };

/** Why an operation cannot be done, in words for the author. */
class Refusal extends Error {}

/** The operations in a value that came from outside, or undefined if it is anything else. */
export function readOperations(value: unknown): Operation[] | undefined {
  return operationsSchema.safeParse(value).data;
}

/** Does all the operations on the text of a diagram, or none if the result would not be a valid diagram. */
export function applyOperations(source: string, operations: Operation[]): EditResult {
  const before = parseDiagram(source);
  if (!before.ok) return { ok: false, messages: describe(source, before.problems) };

  let changed = source;
  const created: CreatedTarget[] = [];
  let selected: Target | undefined;
  const summaries: string[] = [];
  try {
    for (const next of operations) {
      // As it is in the file, because reading it with the format could change its order.
      const diagram: Diagram = JSON.parse(changed);
      const done = apply(diagram, next);
      changed = rewriteJson(changed, diagram);
      if (done.created) created.push(done.created);
      selected = done.created ?? done.selected;
      summaries.push(done.summary);
    }
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, messages: [error.message] };
    throw error;
  }

  const after = parseDiagram(changed);
  if (!after.ok) return { ok: false, messages: describe(changed, after.problems) };
  return { ok: true, source: changed, created, ...(selected && { selected }), summary: summaries.join(" ") };
}

function apply(diagram: Diagram, operation: Operation): Done {
  switch (operation.op) {
    case "add":
      return add(diagram, operation);
    case "addShape":
      return addShape(diagram, operation);
    case "addProject":
      return addProject(diagram, operation);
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
    case "style":
      return restyle(diagram, operation.target, operation.style);
  }
}

type AddingOp = "add" | "addShape" | "addProject";
/** What creates something, whose id comes from what is in it. */
export type Adding<Op extends AddingOp = AddingOp> = Extract<Operation, { op: Op }>;
type Done = { created?: CreatedTarget; selected?: Target; summary: string };

/**
 * The id that `adding` gives to what it creates in `diagram`, so that the operations after it in the same edit can
 * be about that. An operation before it that creates or removes something could change it.
 */
export function idOfNew(diagram: Diagram, adding: Adding): string {
  switch (adding.op) {
    case "add":
      return newId(diagram, adding.element.name, adding.element.type);
    case "addShape":
      return newId(diagram, startOf(adding.text), adding.shape);
    case "addProject":
      return newId(diagram, adding.name, "project");
  }
}

function add(diagram: Diagram, adding: Adding<"add">): Done {
  const { parent, element: { type, name, ...fields } } = adding;
  const element = { id: idOfNew(diagram, adding), type, name, ...fields };
  const values = Object.keys(fields).length > 0 ? ` with ${JSON.stringify(fields)}` : "";
  let place = "";
  let list: unknown[] = diagram.elements;
  if (parent !== undefined) {
    const found = find(diagram, parent, "element");
    const system = found.details;
    if (system.type !== "system") throw new Refusal(`Only a system has items, and ${labelOf(diagram, found)} is not one.`);
    list = system.items ??= [];
    place = ` to ${system.name}`;
  }
  list.push(element); // If the format does not accept it, the final check says why.
  return { created: { kind: "element", id: element.id }, summary: `Added ${type} ${name}${place}${values}.` };
}

function addShape(diagram: Diagram, adding: Adding<"addShape">): Done {
  const { shape, text, from, project } = adding;
  const id = idOfNew(diagram, adding);
  const origin = from === undefined ? undefined : endAt(diagram, from);
  const ownProject = origin && (isShape(origin) ? origin : origin.element).project;
  const inProject = project === undefined ? ownProject : find(diagram, project, "project").details.id;
  (diagram.shapes ??= []).push({
    id,
    shape: shape as GenericShape["shape"], // The final check says if it is not one.
    text,
    ...(inProject && { project: inProject }),
  });
  const after = from === undefined ? "" : ` after ${nameOf(diagram, find(diagram, from, "element", "shape"))}`;
  if (from !== undefined) connect(diagram, from, id);
  return { created: { kind: "shape", id }, summary: `Added ${shape} "${text}"${after}.` };
}

function addProject(diagram: Diagram, adding: Adding<"addProject">): Done {
  const { name } = adding;
  const id = idOfNew(diagram, adding);
  (diagram.projects ??= []).push({ id, name });
  return { created: { kind: "project", id }, summary: `Added project ${name}.` };
}

/** Whole words, and enough of them to tell one id from another. */
const MAX_ID = 30;

/** The start of a text, because an id is no place for a whole one. */
function startOf(text: string): string {
  const line = fileName(text.trim().split(/[\r\n]/)[0]!);
  return line.length <= MAX_ID ? line : line.slice(0, MAX_ID + 1).replace(/-[^-]*$/, "").slice(0, MAX_ID);
}

function connect(diagram: Diagram, from: string, to: string): Done {
  const ends = [from, to].map((id) => find(diagram, id, "element", "shape"));
  const kind = ends.some((end) => end.kind === "shape") ? "flow" : "relation";
  const details = { id: newId(diagram, `${from}-${to}`, kind), from, to };
  if (kind === "flow") (diagram.flows ??= []).push(details);
  else (diagram.relations ??= []).push(details);
  // With the systems, because this may be all that is left to do it again.
  return { created: { kind, id: details.id }, summary: `Added ${kind} ${nameOf(diagram, { kind, details })}.` };
}

/** It comes from the name, and stays the same when the name changes. */
function newId(diagram: Diagram, name: string, type: string): string {
  const used = new Set(everythingIn(diagram).map(({ details }) => details.id));
  const base = fileName(name) || type;
  let id = base;
  for (let count = 2; used.has(id); count++) id = `${base}-${count}`;
  return id;
}

/** They hold the diagram together, so they only change through an operation of their own, or never. */
const STRUCTURE = ["formatVersion", "id", "type", ...Object.keys(KIND_OF), "items", "layout", "__proto__"];

/** A table source is said as its kind, and its location after a middle dot. Other values stay as they are written. */
export function shownSet(field: string, value: unknown): string {
  if (field === "source" && typeof value === "object" && value !== null && "kind" in value) {
    const { kind, location } = value as { kind: string; location?: string };
    return location ? `${kind} · ${location}` : kind;
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

function set(diagram: Diagram, target: Target, field: string, value: unknown): Done {
  const { details, label, system } = findToChange(diagram, target, field);
  if (field === "project" && typeof value === "string") {
    if (system) throw new Refusal(`${details.name} is in the project of its system, ${system.name}. Change it there.`);
    const project = find(diagram, value, "project").details;
    details[field] = value;
    return { selected: target, summary: `Put ${label} in project ${project.name}.` };
  }
  details[field] = value;
  const shown = shownSet(field, value);
  const summary = field === "name" ? `Renamed ${label} to ${shown}.` : `Set ${field} of ${label} to ${shown}.`;
  return { selected: target, summary };
}

function clear(diagram: Diagram, target: Target, field: string): Done {
  const { details, label } = findToChange(diagram, target, field);
  const old = field === "project" ? projectOf(diagram, details) : undefined;
  const summary = old ? `Took ${label} out of project ${old.name}.` : `Cleared ${field} of ${label}.`;
  delete details[field];
  return { selected: target, summary };
}

/** The systems, shared resources and shapes that are in it stay, in no project. */
function removeProject(diagram: Diagram, project: Project): string {
  const members = [...diagram.elements, ...(diagram.shapes ?? [])].filter((box) => box.project === project.id);
  for (const member of members) delete member.project;
  removeWith(diagram, new Set([project.id]));
  diagram.projects = diagram.projects!.filter((other) => other !== project);
  if (members.length === 0) return "";
  const stay = members.length === 1 ? "The box that was in it stays" : `The ${members.length} boxes that were in it stay`;
  return ` ${stay}, in no project.`;
}

/** An element goes with all that would point to nothing without it. */
function remove(diagram: Diagram, target: Target): Done {
  if (target.kind === "diagram") throw new Refusal("The diagram itself cannot be removed.");
  const found = find(diagram, target.id, target.kind);
  const name = labelOf(diagram, found);
  if (found.kind === "relation") {
    diagram.relations = diagram.relations!.filter((other) => other !== found.details);
    forget(diagram, new Set([target.id]));
    return { summary: `Removed ${name}.` };
  }
  if (found.kind === "project") {
    const left = removeProject(diagram, found.details);
    return { summary: `Removed ${name}.${left}` };
  }
  if (found.kind === "flow") {
    diagram.flows = diagram.flows!.filter((other) => other !== found.details);
    forget(diagram, new Set([target.id]));
    return { summary: `Removed ${name}.` };
  }
  if (found.kind === "shape") {
    const flowCount = removeWith(diagram, new Set([target.id])).flows;
    diagram.shapes = diagram.shapes!.filter((other) => other !== found.details);
    return { summary: `Removed ${inWords([name, ...count(flowCount, "flow")])}.` };
  }

  const element = found.details;
  const items = "items" in element ? (element.items ?? []) : [];
  const gone = new Set([element, ...items].map(({ id }) => id));
  diagram.elements = diagram.elements.filter((other) => other !== element);
  const unowned: string[] = [];
  for (const other of diagram.elements) {
    if (isSystem(other)) {
      if (other.items) other.items = other.items.filter((item) => item !== element);
    } else if ("owner" in other && other.owner === element.id) {
      delete other.owner;
      unowned.push(other.name);
    }
  }

  const { relations, flows } = removeWith(diagram, gone);
  const removed = inWords([
    name,
    ...count(items.length, "item"),
    ...count(relations, "relation"),
    ...count(flows, "flow"),
  ]);
  const cleared = unowned.length > 0 ? ` Cleared the owner of ${unowned.join(", ")}.` : "";
  return { summary: `Removed ${removed}.${cleared}` };
}

/** Takes out what is saved about how each of these is drawn. */
function forget(diagram: Diagram, gone: Set<string>): void {
  const { layout } = diagram;
  if (layout) diagram.layout = Object.fromEntries(Object.entries(layout).filter(([id]) => !gone.has(id)));
}

/** Takes out the places of what is gone and all that is linked to it, and says how much that was. */
function removeWith(diagram: Diagram, gone: Set<string>): { relations: number; flows: number } {
  const isLeft = ({ from, to }: { from: string; to: string }) => !gone.has(from) && !gone.has(to);
  const { relations = [], flows = [] } = diagram;
  if (diagram.relations) diagram.relations = relations.filter(isLeft);
  if (diagram.flows) diagram.flows = flows.filter(isLeft);
  const arrows = [...relations, ...flows].filter((arrow) => !isLeft(arrow)).map(({ id }) => id);
  forget(diagram, new Set([...gone, ...arrows]));
  return {
    relations: relations.length - (diagram.relations?.length ?? 0),
    flows: flows.length - (diagram.flows?.length ?? 0),
  };
}

function inWords(parts: string[]): string {
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join();
}

/** Nothing for zero. */
function count(amount: number, name: string): string[] {
  return amount === 0 ? [] : [`${amount} ${name}${amount === 1 ? "" : "s"}`];
}

/** What to change in the style of something. */
export type StyleChange = Extract<Operation, { op: "style" }>["style"];

/** Positions to save, by the id of an element, shape or project. */
export type Places = Extract<Operation, { op: "place" }>["layout"];

/** Without "collapsed", a system stays as it is. */
function place(diagram: Diagram, places: Places): Done {
  const saved = new Map(Object.entries(diagram.layout ?? {}));
  let projects = 0;
  const summaries = Object.entries(places).map(([id, { x, y, collapsed, width, height }]) => {
    const found = find(diagram, id, "element", "shape", "project");
    const name = labelOf(diagram, found);
    if (found.kind === "project") projects++;
    const placed: Record<string, unknown> = {
      ...entryOf(diagram, id),
      x,
      y,
      ...(width !== undefined && { width }),
      ...(height !== undefined && { height }),
    };
    const wasCollapsed = placed.collapsed === true;
    if (collapsed) placed.collapsed = true;
    if (collapsed === false) delete placed.collapsed;
    saved.set(id, placed);
    if (collapsed === undefined || collapsed === wasCollapsed) return `Moved ${name} to ${x}, ${y}.`;
    return `${collapsed ? "Collapsed" : "Expanded"} ${name}.`;
  });
  diagram.layout = Object.fromEntries(saved);
  if (summaries.length === 1) return { summary: summaries[0]! };
  const boxes = summaries.length - projects;
  const parts = [
    ...(boxes === 0 ? [] : [boxes === 1 ? "1 box" : `${boxes} boxes`]),
    ...count(projects, "project"),
  ];
  return { summary: `Saved the place of ${inWords(parts)}.` };
}

/** Changes only how something is drawn, and never where: what has no position still has none. */
function restyle(diagram: Diagram, target: Target, style: StyleChange): Done {
  if (target.kind === "diagram") throw new Refusal("The diagram itself has no style.");
  const name = labelOf(diagram, find(diagram, target.id, target.kind));
  const saved = new Map(Object.entries(diagram.layout ?? {}));
  const entry = { ...entryOf(diagram, target.id) };
  const written: string[] = [];
  const cleared: string[] = [];
  for (const field of STYLE_FIELDS) {
    const value = style[field];
    if (value === undefined) continue;
    if (value === null) {
      if (Object.hasOwn(entry, field)) cleared.push(field);
      delete entry[field];
      continue;
    }
    const misplaced = whyNotFor(field, isArrow(target));
    if (misplaced) throw new Refusal(misplaced);
    const read = readStyleValue(field, value);
    if (!read.ok) throw new Refusal(read.reason);
    entry[field] = read.value;
    written.push(`${field} ${read.value}`);
  }
  if (Object.keys(entry).length > 0) saved.set(target.id, entry);
  else if (cleared.length > 0) saved.delete(target.id);
  if (saved.size > 0) diagram.layout = Object.fromEntries(saved);
  else if (cleared.length > 0) delete diagram.layout;
  const isDefault = written.length === 0 && STYLE_FIELDS.every((field) => !Object.hasOwn(entry, field));
  if (isDefault) return { selected: target, summary: `Put ${name} back to the default style.` };
  const changes = [...written, ...cleared.map((field) => `no ${field}`)];
  return { selected: target, summary: `Changed the style of ${name}: ${changes.join(", ")}.` };
}

/** What has the id, if it is of one of the kinds. */
function find<Kind extends Identified["kind"]>(diagram: Diagram, id: string, ...kinds: [Kind, ...Kind[]]) {
  const found = findById(diagram, id);
  const isWanted = (one: Identified | undefined): one is Extract<Identified, { kind: Kind }> =>
    kinds.some((kind) => kind === one?.kind);
  if (!isWanted(found)) throw new Refusal(`No ${kinds[0]} has the id ${JSON.stringify(id)}. It may have been removed.`);
  return found;
}

/** The fields of what an operation changes, with what to call it in a sentence. */
function findToChange(
  diagram: Diagram,
  target: Target,
  field: string,
): { details: Record<string, unknown>; label: string; system?: System | undefined } {
  if (STRUCTURE.includes(field)) throw new Refusal(`"${field}" cannot be changed here.`);
  if (target.kind === "diagram") return { details: diagram, label: "the diagram" };
  const found = find(diagram, target.id, target.kind);
  return { ...found, label: labelOf(diagram, found) };
}

/** Such as "system orders-api". An arrow has only the names of its ends, without the systems that they are in. */
function labelOf(diagram: Diagram, found: Identified): string {
  if (!isArrow(found)) return `${typeOf(found)} ${nameOf(diagram, found)}`;
  const [from, to] = [found.details.from, found.details.to].map((id) => nameOf(diagram, find(diagram, id, "element", "shape")));
  return `${found.kind} ${from} -> ${to}`;
}

const LISTS = Object.keys(KIND_OF).join("|");
const PLACE = new RegExp(String.raw`\b(${LISTS})\[(\d+)\](?:\.items\[(\d+)\])?(?:\.(\w+(?:\[\d+\])*(?:\.\w+(?:\[\d+\])*)*))?`, "g");

/** For whoever sees boxes and not the file: "name of orders-api" instead of "elements[0].name". */
function describe(source: string, problems: Problem[]): string[] {
  let root: unknown;
  try {
    root = JSON.parse(source);
  } catch {
    return problems.map(({ message }) => message);
  }
  const translate = (text: string) =>
    text.replace(PLACE, (_, list: keyof typeof KIND_OF, index: string, item?: string, field?: string) => {
      const path: Path = [list, Number(index), ...(item === undefined ? [] : ["items", Number(item)])];
      const name = nameAt(root, path, KIND_OF[list]);
      return field ? `${field} of ${name}` : name;
    });
  return problems.map(({ path, message }) => translate(path ? `${path}: ${message}` : message));
}

/** Of what may be written wrong. */
function nameAt(root: unknown, path: Path, kind: Identified["kind"]): string {
  const name = valueAt(root, [...path, kind === "shape" ? "text" : "name"]);
  if (typeof name === "string" && name.trim()) return kind === "shape" ? shorten(name) : name;
  return `this ${valueAt(root, [...path, "type"]) ?? kind}`;
}
