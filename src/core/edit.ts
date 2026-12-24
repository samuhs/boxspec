import { z } from "zod";
import type { Diagram, Flow, GenericShape, Project, Relation } from "./diagram.js";
import { fileName } from "./file-name.js";
import { rewriteJson } from "./json-text.js";
import { entryOf } from "./layout.js";
import { parseDiagram, type Problem } from "./parse.js";
import { valueAt, type Path } from "./path.js";
import { isArrowId, NO_FILL, readStyleValue, STYLE_FIELDS, type StyleField } from "./style.js";
import { flowTitle, isSystem, projectIdOf, projectOf, relationTitle, resolveFlows, resolveRelations, shapeName, type Item } from "./resolved-diagram.js";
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
  return z.array(operation).min(1).safeParse(value).data;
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
    const system = findElement(diagram, parent);
    if (system.type !== "system") throw new Refusal(`Only a system has items, and ${label(system)} is not one.`);
    list = system.items ??= [];
    place = ` to ${system.name}`;
  }
  list.push(element); // If the format does not accept it, the final check says why.
  return { created: { kind: "element", id: element.id }, summary: `Added ${label(element)}${place}${values}.` };
}

function addShape(diagram: Diagram, adding: Adding<"addShape">): Done {
  const { shape, text, from, project } = adding;
  const id = idOfNew(diagram, adding);
  const inProject = project === undefined ? from && projectIdOf(diagram, from) : findProject(diagram, project).id;
  (diagram.shapes ??= []).push({
    id,
    shape: shape as GenericShape["shape"], // The final check says if it is not one.
    text,
    ...(inProject && { project: inProject }),
  });
  const after = from === undefined ? "" : ` after ${nameOf(findBox(diagram, from))}`;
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
  const ends = [from, to].map((id) => findBox(diagram, id));
  if (ends.some((end) => "shape" in end)) {
    const id = newId(diagram, `${from}-${to}`, "flow");
    (diagram.flows ??= []).push({ id, from, to });
    return { created: { kind: "flow", id }, summary: `Added flow ${flowTitle(resolveFlows(diagram).at(-1)!)}.` };
  }
  const id = newId(diagram, `${from}-${to}`, "relation");
  (diagram.relations ??= []).push({ id, from, to });
  // With the systems, because this may be all that is left to do it again.
  const title = relationTitle(resolveRelations(diagram).at(-1)!);
  return { created: { kind: "relation", id }, summary: `Added relation ${title}.` };
}

/** It comes from the name, and stays the same when the name changes. */
function newId(diagram: Diagram, name: string, type: string): string {
  const { projects = [], relations = [], shapes = [], flows = [] } = diagram;
  const used = new Set([...allElements(diagram), ...projects, ...relations, ...shapes, ...flows].map(({ id }) => id));
  const base = fileName(name) || type;
  let id = base;
  for (let count = 2; used.has(id); count++) id = `${base}-${count}`;
  return id;
}

/** They hold the diagram together, so they only change through an operation of their own, or never. */
const STRUCTURE = ["formatVersion", "id", "type", "elements", "items", "projects", "relations", "shapes", "flows", "layout", "__proto__"];

function set(diagram: Diagram, target: Target, field: string, value: unknown): Done {
  const found = findToChange(diagram, target, field);
  const name = labelOf(diagram, target);
  if (field === "project" && typeof value === "string") {
    const project = projectFor(diagram, target, value);
    found[field] = value;
    return { selected: target, summary: `Put ${name} in project ${project.name}.` };
  }
  found[field] = value;
  const shown = typeof value === "string" ? value : JSON.stringify(value);
  const summary = field === "name" ? `Renamed ${name} to ${shown}.` : `Set ${field} of ${name} to ${shown}.`;
  return { selected: target, summary };
}

function clear(diagram: Diagram, target: Target, field: string): Done {
  const found = findToChange(diagram, target, field);
  const name = labelOf(diagram, target);
  const old = field === "project" ? projectOf(diagram, found) : undefined;
  const summary = old ? `Took ${name} out of project ${old.name}.` : `Cleared ${field} of ${name}.`;
  delete found[field];
  return { selected: target, summary };
}

/** The project that a box is going to. */
function projectFor(diagram: Diagram, target: Target, id: string): Project {
  const system = diagram.elements.filter(isSystem).find(({ items }) => items?.some((item) => target.kind === "element" && item.id === target.id));
  if (system) throw new Refusal(`${nameOf(findBox(diagram, (target as { id: string }).id))} is in the project of its system, ${system.name}. Change it there.`);
  return findProject(diagram, id);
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
  const name = labelOf(diagram, target);
  if (target.kind === "relation") {
    findRelation(diagram, target.id);
    diagram.relations = diagram.relations!.filter(({ id }) => id !== target.id);
    forget(diagram, new Set([target.id]));
    return { summary: `Removed ${name}.` };
  }
  if (target.kind === "project") {
    const left = removeProject(diagram, findProject(diagram, target.id));
    return { summary: `Removed ${name}.${left}` };
  }
  if (target.kind === "flow") {
    findFlow(diagram, target.id);
    diagram.flows = diagram.flows!.filter(({ id }) => id !== target.id);
    forget(diagram, new Set([target.id]));
    return { summary: `Removed ${name}.` };
  }
  if (target.kind === "shape") {
    const flowCount = removeWith(diagram, new Set([target.id])).flows;
    diagram.shapes = diagram.shapes!.filter(({ id }) => id !== target.id);
    return { summary: `Removed ${inWords([name, ...count(flowCount, "flow")])}.` };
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
  const summaries = Object.entries(places).map(([id, { x, y, collapsed, width, height }]) => {
    const name = label(diagram.projects?.find((project) => project.id === id) ?? findBox(diagram, id));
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
  const boxes = Object.keys(places).filter((id) => !diagram.projects?.some((project) => project.id === id)).length;
  const parts = [
    ...(boxes === 0 ? [] : [boxes === 1 ? "1 box" : `${boxes} boxes`]),
    ...count(summaries.length - boxes, "project"),
  ];
  return { summary: `Saved the place of ${inWords(parts)}.` };
}

/** Changes only how something is drawn, and never where: what has no position still has none. */
function restyle(diagram: Diagram, target: Target, style: StyleChange): Done {
  if (target.kind === "diagram") throw new Refusal("The diagram itself has no style.");
  const name = labelOf(diagram, target);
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
    if (field === "fillColor" && isArrowId(diagram, target.id)) throw new Refusal(NO_FILL);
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

type Element = Diagram["elements"][number] | Item;

function allElements(diagram: Diagram): Element[] {
  return diagram.elements.flatMap((element) => [element, ...(isSystem(element) ? (element.items ?? []) : [])]);
}

function findElement(diagram: Diagram, id: string): Element {
  const found = allElements(diagram).find((element) => element.id === id);
  if (!found) throw new Refusal(`No element has the id ${JSON.stringify(id)}. It may have been removed.`);
  return found;
}

/** What a flow can link: an element or a shape. */
function findBox(diagram: Diagram, id: string): Element | GenericShape {
  return diagram.shapes?.find((shape) => shape.id === id) ?? findElement(diagram, id);
}

function findToChange(diagram: Diagram, target: Target, field: string): Record<string, unknown> {
  if (STRUCTURE.includes(field)) throw new Refusal(`"${field}" cannot be changed here.`);
  if (target.kind === "diagram") return diagram;
  switch (target.kind) {
    case "element":
      return findElement(diagram, target.id);
    case "relation":
      return findRelation(diagram, target.id);
    case "shape":
      return findShape(diagram, target.id);
    case "flow":
      return findFlow(diagram, target.id);
    case "project":
      return findProject(diagram, target.id);
  }
}

function findRelation(diagram: Diagram, id: string): Relation {
  return findIn(diagram.relations, "relation", id);
}

function findShape(diagram: Diagram, id: string): GenericShape {
  return findIn(diagram.shapes, "shape", id);
}

function findFlow(diagram: Diagram, id: string): Flow {
  return findIn(diagram.flows, "flow", id);
}

function findProject(diagram: Diagram, id: string): Project {
  return findIn(diagram.projects, "project", id);
}

function findIn<Entry extends { id: string }>(list: Entry[] = [], what: string, id: string): Entry {
  const found = list.find((entry) => entry.id === id);
  if (!found) throw new Refusal(`No ${what} has the id ${JSON.stringify(id)}. It may have been removed.`);
  return found;
}

function labelOf(diagram: Diagram, target: Target): string {
  if (target.kind === "diagram") return "the diagram";
  if (target.kind === "element") return label(findElement(diagram, target.id));
  if (target.kind === "shape") return label(findShape(diagram, target.id));
  if (target.kind === "project") return label(findProject(diagram, target.id));
  const { from, to } = target.kind === "flow" ? findFlow(diagram, target.id) : findRelation(diagram, target.id);
  return `${target.kind} ${nameOf(findBox(diagram, from))} -> ${nameOf(findBox(diagram, to))}`;
}

function label(box: { type: string; name: string } | GenericShape | Project): string {
  return `${"shape" in box ? "shape" : "type" in box ? box.type : "project"} ${nameOf(box)}`;
}

function nameOf(box: { name: string } | GenericShape): string {
  return "shape" in box ? shapeName(box) : box.name;
}

const PLACE = /\b(elements\[(\d+)\](?:\.items\[(\d+)\])?|(?:projects|relations|shapes|flows)\[\d+\])(?:\.(\w+(?:\[\d+\])*(?:\.\w+(?:\[\d+\])*)*))?/g;

/** For whoever sees boxes and not the file: "name of orders-api" instead of "elements[0].name". */
function describe(source: string, problems: Problem[]): string[] {
  let root: unknown;
  try {
    root = JSON.parse(source);
  } catch {
    return problems.map(({ message }) => message);
  }
  const nameAt = (path: Path, type: string) => {
    const name = valueAt(root, [...path, type === "shape" ? "text" : "name"]);
    if (typeof name === "string" && name.trim()) return type === "shape" ? shorten(name) : name;
    return `this ${valueAt(root, [...path, "type"]) ?? type}`;
  };
  const translate = (text: string) =>
    text.replace(PLACE, (_, place: string, element?: string, item?: string, field?: string) => {
      const inside = item === undefined ? [] : ["items", Number(item)];
      // Such as "flows[0]", for what is not an element.
      const [list = "", index] = place.split(/[[\]]/);
      const path = element === undefined ? [list, Number(index)] : ["elements", Number(element), ...inside];
      const name = nameAt(path, element === undefined ? list.slice(0, -1) : "element");
      return field ? `${field} of ${name}` : name;
    });
  return problems.map(({ path, message }) => translate(path ? `${path}: ${message}` : message));
}
