import { diagramJsonSchema, isExperimentType, type DiagramKind } from "../core/index.js";

// The format in few words, for an agent that does not have the guide. It comes from the definition that validates it.

interface Schema {
  $ref?: string;
  type?: string;
  const?: unknown;
  enum?: unknown[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  items?: Schema;
  pattern?: string;
  allOf?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  description?: string;
}

type Definitions = Record<string, Schema>;

/** The page chooses the places, and the operations have the colors. */
const LEFT_OUT = ["drawn"];
/** Fields that no operation sets, because they come from the others. */
const STRUCTURE = ["id", "type", "items"];

export function formatText(diagramKind: DiagramKind): string {
  const { $defs, properties = {} } = diagramJsonSchema() as Schema & { $defs: Definitions };
  const typeOf = (definition: Schema) => definition.properties?.type?.const as string | undefined;
  const boxes = Object.entries($defs).filter(([, definition]) => typeOf(definition) !== undefined);
  const ofKind = boxes.filter(([, definition]) => isExperimentType(typeOf(definition)!) === (diagramKind === "experiment"));
  const shared = commonFields(ofKind.map(([, definition]) => definition));
  // What the boxes of the other kind use, and these do not, would only be noise.
  const used = reachable($defs, [...ofKind.map(([name]) => name), "project", "relation", "shape", "flow", "customField"]);
  const values = Object.entries($defs).filter(
    ([name, definition]) => used.has(name) && !LEFT_OUT.includes(name) && typeOf(definition) === undefined && definition.properties,
  );
  const itemsOfSystem = new Set(refsIn($defs.system?.properties?.items));
  const place = (name: string) => {
    if (name === "system" || diagramKind === "experiment") return "";
    return itemsOfSystem.has(name) ? " (item: needs a parent system)" : " (outside a system: no parent)";
  };
  const diagram = Object.entries(properties).filter(([, field]) => refsIn(field).every((name) => !$defs[name]?.properties?.id));
  return [
    '"line" is text in a single line, and "text" can have several. Where a field accepts notApplicable, { "notApplicable": true } says that it does not apply.',
    "",
    "# Fields of the diagram itself",
    ...diagram.filter(([name]) => !["$schema", "layout"].includes(name)).map((field) => fieldLine(field, [])),
    "",
    "# Fields that every box has",
    ...Object.entries(shared).map((field) => fieldLine(field, ["id", "name"])),
    "",
    "# Types of box",
    ...(diagramKind === "architecture" ? ['An item is in the "items" of its system. Add each one with "add" and the id of the system as "parent".'] : []),
    ...ofKind.flatMap(([name, definition]) => [
      `## "${typeOf(definition)}"${place(name)}`,
      ...(definition.description ? [definition.description] : []),
      ...Object.entries(definition.properties!)
        .filter(([field]) => !Object.hasOwn(shared, field) && !STRUCTURE.includes(field))
        .map((field) => fieldLine(field, definition.required ?? [])),
    ]),
    "",
    "# Relations, flows, shapes, projects and the values of the fields above",
    ...values.flatMap(([name, definition]) => [
      `## ${name}`,
      ...(definition.description ? [definition.description] : []),
      ...Object.entries(definition.properties!).map((field) => fieldLine(field, definition.required ?? [])),
    ]),
  ].join("\n");
}

/** Those that are the same in all of them. */
function commonFields(definitions: Schema[]): Record<string, Schema> {
  const [first, ...others] = definitions;
  const isInAll = ([name]: [string, Schema]) => others.every(({ properties }) => properties && Object.hasOwn(properties, name));
  return Object.fromEntries(Object.entries(first?.properties ?? {}).filter((field) => isInAll(field) && field[0] !== "type"));
}

function fieldLine([name, field]: [string, Schema], required: string[]): string {
  const description = field.description ? `. ${field.description}` : "";
  return `- ${name}${required.includes(name) ? " (required)" : ""}: ${valueText(field)}${description}`;
}

/** Such as `"build" | "change"` or `list of field`. */
function valueText(schema: Schema): string {
  if (isOneLine(schema)) return "line";
  const { $ref, const: only, enum: options, anyOf, oneOf, items, type, properties, required = [] } = schema;
  if (only !== undefined) return JSON.stringify(only);
  if (options) return options.map((option) => JSON.stringify(option)).join(" | ");
  if ($ref) return nameIn($ref);
  const either = anyOf ?? oneOf;
  if (either) return [...new Set(either.map(valueText))].join(" | ");
  if (items) return `list of ${valueText(items)}`;
  if (properties) {
    const fields = Object.entries(properties).map(([name, field]) => `${name}${required.includes(name) ? "" : "?"}: ${valueText(field)}`);
    return `{ ${fields.join(", ")} }`;
  }
  return type ?? "any value";
}

/** A text that has its own message about line breaks is not a reference to "line", but accepts the same. */
function isOneLine({ pattern, allOf = [] }: Schema): boolean {
  return pattern === "^[^\\r\\n]*$" || allOf.some(isOneLine);
}

const nameIn = (ref: string) => ref.split("/").at(-1)!;

function refsIn(schema: unknown): string[] {
  return [...(JSON.stringify(schema) ?? "").matchAll(/"\$ref":"#\/\$defs\/([^"]+)"/g)].map((match) => match[1]!);
}

function reachable(definitions: Definitions, from: string[]): Set<string> {
  const found = new Set<string>();
  for (let next = [...from]; next.length > 0; ) {
    const name = next.pop()!;
    if (found.has(name)) continue;
    found.add(name);
    // The boxes in a system are found on their own.
    next = [...next, ...refsIn(definitions[name])];
  }
  return found;
}
