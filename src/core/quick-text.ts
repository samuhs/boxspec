import { isNotApplicable, type Diagram, type Field, type NotApplicable, type Requirement, type System } from "./diagram.js";
import { applyOperations, type Operation, type Target } from "./edit.js";
import { parseDiagram } from "./parse.js";
import { isSameRequirement } from "./requirement-name.js";
import { isSystem, type Item } from "./resolved-diagram.js";

export type QuickText =
  /** `summary` says what the line will do. `suggestions` are whole lines, or the start of one. */
  | { ok: true; operations: Operation[]; summary: string; suggestions: string[] }
  /** `message` says why it can do nothing as it is. */
  | { ok: false; message: string; suggestions: string[] };

/** Why a line does nothing, in words for the author. */
class Refusal extends Error {}

const KINDS = {
  drawing: "the drawing",
  system: "a system",
  endpoint: "an endpoint",
  component: "a component",
  tool: "a tool",
  database: "a database",
  queue: "a queue",
  "shared database": "a shared database",
  "shared queue": "a shared queue",
};
type Kind = keyof typeof KINDS;

/** What a line is about. */
interface Subject {
  target: Target;
  kind: Kind;
  name: string;
  /** Its fields, as they are now. */
  fields: Record<string, unknown>;
  diagram: Diagram;
}

interface Change {
  operations: Operation[];
  summary: string;
}

/** A word that the author cannot use as a name, because it says what the rest of the line is. */
interface Word {
  /** Whether a name comes after it, as in "db rates: PostgreSQL". */
  takesName?: true;
  /** Where it can be used. Nowhere, if it is about a relation. */
  on: Kind[];
  acceptsNotApplicable?: true;
  /** What can come after the ":", when that is known. */
  options?: (subject: Subject) => string[];
  read: (subject: Subject, value: Value, name: string) => Change;
}

/** What comes after the ":", if anything does. */
type Value = string | NotApplicable | undefined;

const relationWord: Word = { on: [], read: () => refuseRelation() };

const WORDS: Record<string, Word> = {
  endpoint: adding("endpoint", "protocol", ["system"]),
  tool: { ...adding("tool", "description", ["system"]), acceptsNotApplicable: true },
  db: { ...adding("database", "technology", ["drawing", "system"]), acceptsNotApplicable: true },
  queue: { ...adding("queue", "technology", ["drawing", "system"]), acceptsNotApplicable: true },
  stack: { ...replacing("stack", textIn), acceptsNotApplicable: true, on: ["system"] },
  repo: { ...replacing("repository", textIn), on: ["system"] },
  in: { ...replacing("input", fieldsIn), acceptsNotApplicable: true, on: ["endpoint", "tool"] },
  out: { ...replacing("output", fieldsIn), acceptsNotApplicable: true, on: ["endpoint", "tool"] },
  err: { on: ["endpoint"], acceptsNotApplicable: true, read: readError },
  auth: { ...replacing("authentication", textIn), acceptsNotApplicable: true, on: ["endpoint"] },
  entities: { ...replacing("entities", splitList), on: ["database", "shared database"] },
  topic: { takesName: true, on: ["queue", "shared queue"], read: readTopic },
  owner: {
    ...replacing("owner", ownerIn),
    acceptsNotApplicable: true,
    on: ["shared database", "shared queue"],
    options: ({ diagram }) => diagram.elements.filter(isSystem).map(({ name }) => name),
  },
  req: { takesName: true, on: ["system", "endpoint"], read: readRequirement },
  status: {
    ...replacing("status", (value) => value.toLowerCase()),
    on: (Object.keys(KINDS) as Kind[]).filter((kind) => kind !== "drawing"),
    options: () => ["build", "change", "existing"],
  },
  note: {
    on: Object.keys(KINDS) as Kind[],
    read: (subject, value) => append(subject, "notes", shown(value), `Add note to ${subject.name}`),
  },
  protocol: relationWord,
  sync: relationWord,
  async: relationWord,
  timeout: relationWord,
  fail: relationWord,
  case: relationWord,
};

/** What a line typed by the author does to `target`. The rules are fixed: nothing in it is guessed. */
export function interpretQuickText(source: string, target: Target, line: string): QuickText {
  let suggestions: string[] = [];
  try {
    const subject = findSubject(source, target);
    suggestions = suggest(subject, line.trimStart());
    const change = read(subject, line.trim());
    const result = applyOperations(source, change.operations);
    if (!result.ok) throw new Refusal(result.messages.join(" "));
    return { ok: true, ...change, suggestions };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, message: error.message, suggestions };
    throw error;
  }
}

function findSubject(source: string, target: Target): Subject {
  const parsed = parseDiagram(source);
  if (!parsed.ok) throw new Refusal("The diagram has errors. Correct them in the file first.");
  const { diagram } = parsed;
  if (target.kind === "relation") return refuseRelation();
  if (target.kind === "diagram") {
    return { target, kind: "drawing", name: "the diagram", fields: diagram, diagram };
  }
  for (const element of diagram.elements) {
    if (element.id === target.id) {
      const kind = isSystem(element) ? element.type : (`shared ${element.type}` as const);
      return { target, kind, name: element.name, fields: element, diagram };
    }
    const item: Item | undefined = isSystem(element) ? element.items?.find(({ id }) => id === target.id) : undefined;
    if (item) return { target, kind: item.type, name: item.name, fields: item, diagram };
  }
  throw new Refusal("What this line is about is no longer in the diagram.");
}

function read(subject: Subject, line: string): Change {
  if (line === "") throw new Refusal(`Type what to do to ${subject.name}.`);
  if (line.startsWith("->")) return refuseRelation();
  if (line.startsWith("?")) {
    const question = line.slice(1).trim();
    if (!question) throw new Refusal('Write the question after "?".');
    return append(subject, "questions", question, `Add question about ${subject.name}`);
  }

  const { word, rest, value } = split(line);
  // "note" is reserved, but not "note taker", because no name comes after it.
  const known = findWord(word);
  if (known && (known.takesName || rest === "")) {
    if (known === relationWord) return refuseRelation();
    if (!known.on.includes(subject.kind)) throw misplaced(word, known, subject);
    if (known.takesName && !rest) throw new Refusal(`Write a name after "${word}", such as "${word} name: value".`);
    if (!known.takesName && !value) throw new Refusal(`Write a value after "${word}:".`);
    const isNotApplicable = value.toLowerCase() === "n/a" && word !== "note";
    if (isNotApplicable && !known.acceptsNotApplicable) {
      throw new Refusal(`"${word}" cannot be "n/a". Write its value, or leave it out.`);
    }
    return known.read(subject, isNotApplicable ? { notApplicable: true } : value || undefined, rest);
  }
  if (subject.kind !== "drawing" && subject.kind !== "system") {
    const words = wordsOn(subject.kind).map((start) => start.trim());
    throw new Refusal(`${capitalize(KINDS[subject.kind])} takes only lines that start with ${words.join(", ")} or ?.`);
  }
  return readName(subject, line);
}

function misplaced(word: string, { on }: Word, { kind, name }: Subject): Refusal {
  // "a database" says enough for a shared one too.
  const places = on.filter((place) => !on.some((other) => place === `shared ${other}`));
  const allowed = places.map((place) => KINDS[place]).join(" or ");
  const actual = kind === "drawing" ? "this line is about the drawing" : `${name} is ${KINDS[kind]}`;
  return new Refusal(`"${word}" is for ${allowed}, and ${actual}.`);
}

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

/** A line without a word in front: an endpoint by its method and route, or the name of a system or component. */
function readName(subject: Subject, line: string): Change {
  const [method = "", route = "", ...more] = line.split(/\s+/);
  const isMethod = METHODS.includes(method);
  // "PATCH manager: ..." is a name, but "POST orders" is more likely a route without its "/".
  const isUnfinished = isMethod && !line.includes(":");
  if (METHODS.includes(method.toUpperCase()) && (route.startsWith("/") || isUnfinished)) {
    if (subject.kind === "drawing") throw new Refusal("An endpoint goes in a system. Select the system first.");
    if (!isMethod) throw new Refusal(`Write the method in capital letters: ${method.toUpperCase()} ${route}`);
    if (!route.startsWith("/")) throw new Refusal(`Write the route after ${method}, starting with "/".`);
    if (more.length > 0) throw new Refusal("Write only the method and the route. The rest goes in the endpoint.");
    return add(subject, "endpoint", `${method} ${route}`);
  }

  const { head, value } = split(line);
  if (!head) throw new Refusal('Write a name before ":".');
  const isNotApplicable = value.toLowerCase() === "n/a";
  if (subject.kind === "drawing") {
    return add(subject, "system", head, "stack", isNotApplicable ? { notApplicable: true } : value);
  }
  if (isNotApplicable) throw new Refusal('The responsibility of a component cannot be "n/a". Write it, or leave it out.');
  return add(subject, "component", head, "responsibility", value);
}

function findWord(word: string): Word | undefined {
  return Object.hasOwn(WORDS, word) ? WORDS[word] : undefined;
}

/** Everything around the first ":". */
function split(line: string): { head: string; word: string; rest: string; value: string } {
  const colon = line.includes(":") ? line.indexOf(":") : line.length;
  const head = line.slice(0, colon).trim();
  const word = /^\S*/.exec(head)![0];
  return { head, word, rest: head.slice(word.length).trim(), value: line.slice(colon + 1).trim() };
}

function refuseRelation(): never {
  throw new Refusal("Relations cannot be typed here yet. Create them in the file, and change them in the panel.");
}

// What each word does

function adding(type: string, field: string, on: Kind[]): Word {
  return { takesName: true, on, read: (subject, value, name) => add(subject, type, name, field, value) };
}

function add({ target, kind }: Subject, type: string, name: string, field?: string, value?: Value): Change {
  const details = field && value ? { [field]: value } : {};
  const isShared = kind === "drawing" && type !== "system";
  return {
    operations: [
      { op: "add", ...(target.kind === "element" && { parent: target.id }), element: { type, name, ...details } },
    ],
    summary: `Add ${isShared ? "shared " : ""}${type} ${name}${value ? `, with ${field} ${shown(value)}` : ""}`,
  };
}

function replacing(field: string, valueIn: (text: string, subject: Subject) => string | string[] | Field[]): Pick<Word, "read"> {
  return {
    read: (subject, value) => set(subject, field, typeof value === "string" ? valueIn(value, subject) : value!),
  };
}

/** Shows what was there, because it goes away. */
function set(subject: Subject, field: string, value: string | string[] | Field[] | NotApplicable): Change {
  const { name, fields, target, diagram } = subject;
  const old = fields[field];
  const inWords = (content: unknown) => {
    const owner = field === "owner" && diagram.elements.find(({ id }) => id === content);
    if (!owner) return shown(content);
    const hasTwin = diagram.elements.some((other) => isSystem(other) && other !== owner && other.name === owner.name);
    return hasTwin ? `${owner.name} (id ${owner.id})` : owner.name;
  };
  const hasOld = old !== undefined && !(Array.isArray(old) && old.length === 0);
  return {
    operations: [{ op: "set", target, field, value }],
    summary: hasOld
      ? `Change ${field} of ${name} from ${inWords(old)} to ${inWords(value)}`
      : `Set ${field} of ${name} to ${inWords(value)}`,
  };
}

function append({ target, fields }: Subject, field: string, entry: string, what: string): Change {
  const old = fields[field];
  return {
    operations: [{ op: "set", target, field, value: [...(Array.isArray(old) ? old : []), entry] }],
    summary: `${what}: ${entry}`,
  };
}

function readError(subject: Subject, value: Value): Change {
  // One error after "does not apply" is a change of mind, and not one more of them.
  if (typeof value !== "string") return set(subject, "errors", value!);
  if (isNotApplicable(subject.fields.errors)) return set(subject, "errors", [value]);
  return append(subject, "errors", value, `Add error to ${subject.name}`);
}

function readTopic(subject: Subject, value: Value, name: string): Change {
  const topic = { name, ...(typeof value === "string" && { fields: fieldsIn(value) }) };
  return putNamed(subject, "topics", topic, "topic", (other) => other.name === name);
}

function readRequirement(subject: Subject, value: Value, name: string): Change {
  if (typeof value !== "string") throw new Refusal(`Write the value of ${name}, such as "req ${name}: 300 ms".`);
  return putNamed(subject, "requirements", { name, value }, "requirement", (other) => isSameRequirement(other.name, name));
}

type Named = Requirement | { name: string; fields?: Field[] };

/** Takes the place of the entry with the same name, or goes to the end. */
function putNamed(
  { target, name, fields }: Subject,
  field: string,
  entry: Named,
  what: string,
  isSame: (other: Named) => boolean,
): Change {
  const list = (fields[field] ?? []) as Named[];
  const old = list.find(isSame);
  const value = old ? list.map((other) => (other === old ? entry : other)) : [...list, entry];
  const contentOf = (named: Named) => shown("value" in named ? named.value : named.fields) || "no fields";
  return {
    operations: [{ op: "set", target, field, value }],
    summary: old
      ? `Change ${what} ${old.name} of ${name} from ${contentOf(old)} to ${contentOf(entry)}`
      : `Add ${what} ${entry.name} to ${name}: ${contentOf(entry)}`,
  };
}

function textIn(value: string): string {
  return value;
}

/** By name, as the author sees it. The id tells apart two systems with the same name. */
function ownerIn(wanted: string, { diagram }: Subject): string {
  const systems = diagram.elements.filter(isSystem);
  const isAlike = ({ name }: System) => name.toLowerCase() === wanted.toLowerCase();
  const exact = systems.filter(({ name }) => name === wanted);
  const found = exact.length > 0 ? exact : systems.filter(isAlike);
  if (found.length === 1) return found[0]!.id;
  if (systems.some(({ id }) => id === wanted)) return wanted;
  if (found.length > 1) {
    const ids = found.map(({ id }) => id).join(", ");
    throw new Refusal(`${found.length} systems are named ${wanted}. Write the id of one of them: ${ids}.`);
  }
  if (systems.length === 0) throw new Refusal("There is no system yet to be the owner.");
  throw new Refusal(`No system is named ${wanted}. There is: ${systems.map(({ name }) => name).join(", ")}.`);
}

/** Such as "sku string*, coupon string?, note": "*" is required, "?" is optional, and without them it is not decided. */
function fieldsIn(value: string): Field[] {
  return splitList(value).map((text) => {
    const mark = /[*?]$/.exec(text)?.[0];
    const [, name = "", type = ""] = /^(\S*)\s*(.*)$/.exec(mark ? text.slice(0, -1).trim() : text)!;
    if (!name) throw new Refusal(`Write the name of the field before "${mark}".`);
    return { name, ...(type && { type }), ...(mark && { required: mark === "*" }) };
  });
}

/** The commas inside brackets, as in "map<string, int>", belong to the entry. */
function splitList(value: string): string[] {
  const entries = [""];
  let depth = 0;
  for (const letter of value) {
    if ("<([{".includes(letter)) depth++;
    if (">)]}".includes(letter)) depth = Math.max(0, depth - 1);
    if (letter === "," && depth === 0) entries.push("");
    else entries[entries.length - 1] += letter;
  }
  const filled = entries.map((entry) => entry.trim()).filter((entry) => entry !== "");
  if (filled.length === 0) throw new Refusal('Write a value before ",".');
  return filled;
}

/** A value in a sentence. */
function shown(value: unknown): string {
  if (isNotApplicable(value)) return "not applicable";
  if (!Array.isArray(value)) return typeof value === "string" ? value : "";
  return value.map((entry: string | Field) => (typeof entry === "string" ? entry : describeField(entry))).join(", ");
}

function describeField({ name, type, required, note }: Field): string {
  const mark = required === undefined ? "" : required ? " (required)" : " (optional)";
  return `${name}${type ? ` ${type}` : ""}${mark}${note ? ` [${note}]` : ""}`;
}

// Suggestions

/** How each line that fits there starts. */
function wordsOn(kind: Kind): string[] {
  return Object.entries(WORDS)
    .filter(([, { on }]) => on.includes(kind))
    .map(([word, { takesName }]) => (takesName ? `${word} ` : `${word}: `));
}

function suggest(subject: Subject, typed: string): string[] {
  const { word, rest } = split(typed);
  const known = findWord(word);
  let lines = [...wordsOn(subject.kind), "? "];
  if (subject.kind === "system" && typed) lines.push(...METHODS.map((method) => `${method} /`));
  if (known && typed.includes(":") && rest === "" && known.on.includes(subject.kind)) {
    const options = [...(known.options?.(subject) ?? []), ...(known.acceptsNotApplicable ? ["n/a"] : [])];
    lines = options.map((option) => `${word}: ${option}`);
  }
  const start = typed.toLowerCase();
  return lines.filter((line) => line.toLowerCase().startsWith(start) && line.length > typed.length);
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
