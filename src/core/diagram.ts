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

const statuses = ["build", "change", "existing"] as const;

const elementBase = {
  id: line,
  name: line,
  /** An item without it has the status of its system; a system without it is to build. */
  status: z
    .enum(statuses, { error: `Unknown status. Use one of: ${statuses.join(", ")}.` })
    .optional(),
  notes: z.array(text).optional(),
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

const endpoint = object({
  ...elementBase,
  type: z.literal("endpoint"),
  protocol: line.optional(),
  input: z.array(field).optional(),
  output: z.array(field).optional(),
  errors: z.array(line).optional(),
  authentication: line.optional(),
});

const component = object({
  ...elementBase,
  type: z.literal("component"),
  responsibility: text.optional(),
});

const system = object({
  ...elementBase,
  type: z.literal("system"),
  name: line.refine((name) => fileName(name) !== "", {
    error: "The export file is named after this. Use at least one letter or digit.",
  }),
  stack: line.optional(),
  repository: line.optional(),
  items: z.array(oneOf([endpoint, component])).optional(),
});

const relation = object({
  id: line,
  /** Ids of the systems, or of the items inside them, that the relation links. */
  from: line,
  to: line,
  protocol: line.optional(),
  sync: z.boolean().optional(),
  timeout: line.optional(),
  onFailure: line.optional(),
  notes: elementBase.notes,
});

/** The single definition of the diagram format. */
export const diagramSchema = object({
  formatVersion: z.literal(FORMAT_VERSION),
  name: line,
  objective: text.optional(),
  notes: z.array(text).optional(),
  elements: z.array(oneOf([system])),
  relations: z.array(relation).optional(),
  /** Visual positions, by element id. Never used by the export. */
  layout: z.record(z.string(), z.unknown()).optional(),
});

export type Diagram = z.infer<typeof diagramSchema>;
export type Status = (typeof statuses)[number];
export type System = z.infer<typeof system>;
export type Endpoint = z.infer<typeof endpoint>;
export type Component = z.infer<typeof component>;
export type Relation = z.infer<typeof relation>;
export type Field = z.infer<typeof field>;
