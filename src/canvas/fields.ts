import {
  BOX_KINDS,
  elementStatus,
  endName,
  flowEndName,
  flowTitle,
  isContract,
  isSystem,
  nameAmong,
  relationTitle,
  resolveFlows,
  resolveRelations,
  SHAPE_FORMS,
  shapeName,
  type Diagram,
  type Item,
  type Operation,
  type SharedResource,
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

/** The element, relation, shape, flow or project with the id. An id is unique among all of them. */
export function findPart(diagram: Diagram, id: string | undefined): Part | undefined {
  if (id === undefined) return undefined;
  for (const element of diagram.elements) {
    if (element.id === id) return elementPart(element);
    const item = isSystem(element) ? element.items?.find((other) => other.id === id) : undefined;
    if (item) return { ...elementPart(item), system: element as System };
  }
  const shape = diagram.shapes?.find((other) => other.id === id);
  if (shape) {
    const name = shapeName(shape);
    const origin = originOf(diagram, id);
    return { target: { kind: "shape", id }, type: "shape", name, title: `shape ${name}`, values: shape, ...(origin && { origin }) };
  }
  const project = diagram.projects?.find((other) => other.id === id);
  if (project) {
    const { name } = project;
    return { target: { kind: "project", id }, type: "project", name, title: `project ${name}`, values: project };
  }
  const flow = diagram.flows && resolveFlows(diagram).find(({ details }) => details.id === id);
  if (flow) {
    const name = flowTitle(flow);
    const origin = { id: flow.details.from, name: flowEndName(flow.from) };
    return { target: { kind: "flow", id }, type: "flow", name, title: `flow ${name}`, values: flow.details, origin };
  }
  const relation = resolveRelations(diagram).find(({ details }) => details.id === id);
  if (!relation) return undefined;
  const name = relationTitle(relation);
  const origin = { id: relation.details.from, name: endName(relation.from) };
  return { target: { kind: "relation", id }, type: "relation", name, title: `relation ${name}`, values: relation.details, origin };
}

/**
 * What a shape comes after: an element or a shape that is before it in the file. Going back from one
 * to the other always ends, also in a loop.
 */
function originOf(diagram: Diagram, id: string): Part["origin"] {
  const place = (shape: string) => diagram.shapes!.findIndex((other) => other.id === shape);
  const flow = resolveFlows(diagram).find(({ details: { from, to } }) => to === id && place(from) < place(id));
  return flow && { id: flow.details.from, name: flowEndName(flow.from) };
}

function elementPart(element: System | SharedResource | Item): Part {
  const { id, type, name } = element;
  return { target: { kind: "element", id }, type, name, title: `${type} ${name}`, values: element };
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
  /** A list with one entry in each line. */
  | { kind: "lines"; hint: string }
  /** A list whose entries can have several lines. */
  | { kind: "texts" }
  | { kind: "rows"; columns: FieldSpec[] }
  | { kind: "choice"; options: Option[] }
  /** Nothing to type: it only applies or not. */
  | { kind: "mark"; reason: string }
  /** Why there is nothing to fill in here. */
  | { kind: "closed"; reason: string };

export type FieldSpec = Control & {
  field: string;
  isRequired?: boolean;
  /** Whether the author can say that it does not apply. */
  canBeNotApplicable?: boolean;
};

const NAME: FieldSpec = { field: "name", kind: "line", isRequired: true };
const ANNOTATIONS: FieldSpec[] = [
  { field: "notes", kind: "texts" },
  { field: "questions", kind: "texts" },
  { field: "customFields", kind: "rows", columns: [NAME, { field: "value", kind: "text", isRequired: true }] },
];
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
    kind: "choice",
    options: [
      { value: undefined, label: "not said" },
      { value: true, label: "required" },
      { value: false, label: "optional" },
    ],
  },
  { field: "note", kind: "line" },
];
const INPUT: FieldSpec = { field: "input", kind: "rows", columns: DATA_FIELDS, canBeNotApplicable: true };
const OUTPUT: FieldSpec = { ...INPUT, field: "output" };
/** What the author says that a box is. Any text will do. */
const BOX_KIND: FieldSpec = { field: "kind", kind: "line", hint: "such as worker", suggestions: BOX_KINDS };
const technology = (hint: string): FieldSpec => ({ field: "technology", kind: "line", hint: `such as ${hint}`, canBeNotApplicable: true });

/**
 * The fields of a part, in the order that they are filled in. What is decided comes before the name,
 * because the heading of the panel already shows it and F2 changes it.
 */
export function fieldsOf(diagram: Diagram, part: Part): FieldSpec[] {
  const rest = [NAME, ...ANNOTATIONS];
  const status = statusOf(part);
  // Only a shared resource has one.
  const owner = part.system ? [] : [ownerIn(diagram)];
  // An item is in the one of its system.
  const project = part.system ? [] : projectIn(diagram);
  switch (part.type) {
    case "diagram":
      return [{ field: "objective", kind: "text" }, ...rest];
    case "system":
      return [
        { field: "stack", kind: "line", hint: "such as Python, FastAPI", canBeNotApplicable: true },
        BOX_KIND,
        status,
        ...project,
        { field: "repository", kind: "line" },
        REQUIREMENTS,
        ...rest,
      ];
    case "endpoint":
      return [
        { field: "protocol", kind: "line", hint: "HTTP, if left empty" },
        INPUT,
        OUTPUT,
        { field: "errors", kind: "lines", hint: "such as 404: unknown order", canBeNotApplicable: true },
        { field: "authentication", kind: "line", hint: "such as Bearer JWT", canBeNotApplicable: true },
        status,
        REQUIREMENTS,
        ...rest,
      ];
    case "component":
      return [{ field: "responsibility", kind: "text" }, BOX_KIND, status, ...rest];
    case "tool":
      return [{ field: "description", kind: "text", canBeNotApplicable: true }, INPUT, OUTPUT, status, ...rest];
    case "database":
      return [technology("PostgreSQL"), { field: "entities", kind: "lines", hint: "such as orders" }, ...owner, status, ...project, ...rest];
    case "queue": {
      const topics: FieldSpec = {
        field: "topics",
        kind: "rows",
        columns: [NAME, { field: "fields", kind: "rows", columns: DATA_FIELDS }],
      };
      return [technology("RabbitMQ"), topics, ...owner, status, ...project, ...rest];
    }
    case "shape":
      return [
        { field: "text", kind: "text", isRequired: true },
        { field: "shape", kind: "choice", isRequired: true, options: SHAPE_FORMS.map((form) => ({ value: form, label: form })) },
        ...project,
      ];
    case "project":
      return [NAME];
    case "flow": {
      const shapes = (diagram.shapes ?? []).map((shape): Option => ({ value: shape.id, label: shapeName(shape), group: "Shapes" }));
      const end: Control = { kind: "choice", options: [...shapes, ...endsIn(diagram)] };
      return [
        { field: "label", kind: "line", hint: "such as yes" },
        { field: "from", ...end, isRequired: true },
        { field: "to", ...end, isRequired: true },
      ];
    }
    default:
      return [...relationFields(diagram, part), ...ANNOTATIONS];
  }
}

function relationFields(diagram: Diagram, { values }: Part): FieldSpec[] {
  const relation = resolveRelations(diagram).find(({ details }) => details.id === values.id)!;
  const end: Control = { kind: "choice", options: endsIn(diagram) };
  return [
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
    { field: "timeout", kind: "line", hint: "such as 1 s" },
    { field: "onFailure", kind: "line", canBeNotApplicable: true },
    isContract(relation)
      ? { field: "scenarios", kind: "lines", hint: "such as unknown sku: order refused" }
      : {
          field: "scenarios",
          kind: "closed",
          reason: "Only for a relation between systems or with a shared resource. This one stays inside one system.",
        },
    { field: "from", ...end, isRequired: true },
    { field: "to", ...end, isRequired: true },
    relation.to.item?.type === "endpoint"
      ? { field: "endpoint", kind: "closed", reason: "“To” already points to an endpoint." }
      : { field: "endpoint", kind: "mark", reason: "Mark n/a if the destination has no endpoint.", canBeNotApplicable: true },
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

/** Nothing to choose while there is no project. */
function projectIn({ projects = [] }: Diagram): FieldSpec[] {
  const options = projects.map((project): Option => ({ value: project.id, label: nameAmong(projects, project) }));
  return options.length > 0 ? [{ field: "project", kind: "choice", options: [{ value: undefined, label: "none" }, ...options] }] : [];
}

/** Everything that a relation can link. */
function endsIn(diagram: Diagram): Option[] {
  return diagram.elements.flatMap((element) => {
    if (!isSystem(element)) return [{ value: element.id, label: element.name, group: "Shared resources" }];
    const items = (element.items ?? []).map(({ id, name }) => ({ value: id, label: name, group: element.name }));
    return [{ value: element.id, label: `${element.name}, the whole system`, group: element.name }, ...items];
  });
}

/** What a control shows for the value of a field. */
export function shownValue({ kind }: Control, saved: unknown): unknown {
  if (kind === "choice" || kind === "mark") return saved;
  if (kind === "line" || kind === "text") return typeof saved === "string" ? saved : "";
  const list = Array.isArray(saved) ? saved : [];
  return kind === "lines" ? list.join("\n") : list;
}

/** The value of a field for what its control shows, or undefined if nothing was filled in. */
export function typedValue(spec: FieldSpec, shown: unknown, saved: unknown): unknown {
  return tidy(spec, shown, new Set(textsIn(saved)), Array.isArray(saved) && saved.length === 0);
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
  if (spec.kind !== "rows") return [path];
  return ((shown ?? []) as Row[]).flatMap((row, index) =>
    spec.columns.flatMap((column) => pathsOf(column, `${path}[${index}].${column.field}`, row[column.field])),
  );
}

export function isArrow<Any extends Target>(target: Any | undefined): target is Extract<Any, { kind: "relation" | "flow" }> {
  return target?.kind === "relation" || target?.kind === "flow";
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
