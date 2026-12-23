import { z } from "zod";
import { fileName } from "./file-name.js";

export const FORMAT_VERSION = 1;

/** Text of any size, exported as written. */
const text = z.string().refine((value) => value.trim() !== "", {
  error: "This is empty. Write a value.",
  abort: true,
});

/** Text used inside a heading or a list, where a line break would change the export's structure. */
const line = text.refine((value) => !/[\r\n]/.test(value), {
  error: 'This must be a single line. Remove the line breaks; longer text can go in "notes".',
  abort: true,
});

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
});

/** A field that is an open decision while empty. The author can say that it does not apply. */
function orNotApplicable<Schema extends z.ZodType>(schema: Schema) {
  return z.union([schema, notApplicable]).optional();
}

const statuses = ["build", "change", "existing"] as const;

/**
 * Something the format does not foresee, in the author's words. It has a list
 * of its own, so that a mistyped known field is still an error.
 */
const customField = object({ name: line, value: text });

/** What the author can add to any element, to a relation and to the whole diagram. */
const annotations = {
  customFields: z.array(customField).optional(),
  notes: z.array(text).optional(),
  /** What the author has not decided yet, in their words. */
  questions: z.array(text).optional(),
};

const elementBase = {
  id: line,
  name: line,
  /** An item without it has the status of its system; a system or shared resource without it is to build. */
  status: z
    .enum(statuses, { error: `Unknown status. Use one of: ${statuses.join(", ")}.` })
    .optional(),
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
});

/** Such as "p95" and "200 ms". */
const requirement = object({ name: line, value: line });

const endpoint = object({
  ...elementBase,
  type: z.literal("endpoint"),
  protocol: line.optional(),
  input: orNotApplicable(z.array(field)),
  output: orNotApplicable(z.array(field)),
  errors: orNotApplicable(z.array(line)),
  authentication: orNotApplicable(line),
  requirements: z.array(requirement).optional(),
});

const component = object({
  ...elementBase,
  type: z.literal("component"),
  responsibility: text.optional(),
});

const tool = object({
  ...elementBase,
  type: z.literal("tool"),
  description: orNotApplicable(text),
  input: orNotApplicable(z.array(field)),
  output: orNotApplicable(z.array(field)),
});

const database = object({
  ...elementBase,
  type: z.literal("database"),
  technology: orNotApplicable(line),
  /** What it stores, such as "orders". */
  entities: z.array(line).optional(),
});

const queue = object({
  ...elementBase,
  type: z.literal("queue"),
  technology: orNotApplicable(line),
  topics: z.array(object({ name: line, fields: z.array(field).optional() })).optional(),
});

const system = object({
  ...elementBase,
  type: z.literal("system"),
  name: line.refine((name) => fileName(name) !== "", {
    error: "The export file is named after this. Use at least one letter or digit.",
  }),
  stack: orNotApplicable(line),
  repository: line.optional(),
  requirements: z.array(requirement).optional(),
  items: z.array(oneOf([endpoint, component, tool, database, queue])).optional(),
});

/** A database or queue outside any system can say which one is responsible for it. */
const owner = { owner: orNotApplicable(line) };
const sharedDatabase = object({ ...database.shape, ...owner });
const sharedQueue = object({ ...queue.shape, ...owner });

const relation = object({
  id: line,
  /** Ids of the systems, of the items inside them or of the shared resources that the relation links. */
  from: line,
  to: line,
  /** Only to say that no endpoint applies. The endpoint itself goes in "to". */
  endpoint: notApplicable.optional(),
  protocol: orNotApplicable(line),
  sync: z.boolean().optional(),
  timeout: line.optional(),
  onFailure: orNotApplicable(line),
  ...annotations,
});

/** The single definition of the diagram format. */
export const diagramSchema = object({
  formatVersion: z.literal(FORMAT_VERSION),
  name: line,
  objective: text.optional(),
  ...annotations,
  elements: z.array(oneOf([system, sharedDatabase, sharedQueue])),
  relations: z.array(relation).optional(),
  /** Visual positions, by element id. Never used by the export. */
  layout: z.record(z.string(), z.unknown()).optional(),
});

export type NotApplicable = z.infer<typeof notApplicable>;

export function isNotApplicable(value: unknown): value is NotApplicable {
  return typeof value === "object" && value !== null && "notApplicable" in value;
}

/** The value of a field, if it has one. */
export function valueOf<Value>(field: Value | NotApplicable | undefined): Value | undefined {
  return isNotApplicable(field) ? undefined : field;
}

export type Diagram = z.infer<typeof diagramSchema>;
export type Status = (typeof statuses)[number];
export type System = z.infer<typeof system>;
export type Endpoint = z.infer<typeof endpoint>;
export type Component = z.infer<typeof component>;
export type Tool = z.infer<typeof tool>;
export type Database = z.infer<typeof database>;
export type Queue = z.infer<typeof queue>;
export type SharedResource = z.infer<typeof sharedDatabase> | z.infer<typeof sharedQueue>;
export type Relation = z.infer<typeof relation>;
export type Annotations = Pick<Diagram, keyof typeof annotations>;
export type Requirement = z.infer<typeof requirement>;
export type Field = z.infer<typeof field>;
