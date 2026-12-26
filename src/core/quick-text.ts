import { BOX_KINDS, isNotApplicable, type Diagram, type Field, type NotApplicable, type Requirement } from "./diagram.js";
import { applyOperations, idOfNew, type Operation, type Target } from "./edit.js";
import { findById, nameOf, resolveRelation, typeOf, type Identified } from "./identified.js";
import { parseDiagram } from "./parse.js";
import { isSameRequirement } from "./requirement-name.js";
import {
  endId,
  endName,
  endsIn,
  hasTwin,
  isContract,
  isSystem,
  nameAmong,
  shapeName,
} from "./resolved-diagram.js";

export type QuickText =
  /**
   * `source` is the text of the diagram after the line, for the next one to be read over it. `summary` says what
   * the line will do. `suggestions` are whole lines, or the start of one.
   */
  | { ok: true; operations: Operation[]; source: string; summary: string; suggestions: string[] }
  /** `message` says why it can do nothing as it is. */
  | { ok: false; message: string; suggestions: string[] };

/** Why a line does nothing, in words for the author. */
class Refusal extends Error {}

/** What a line can be about. The "kind" that the author gives to a box is only a field of it. */
const KINDS = {
  drawing: "the drawing",
  system: "a system",
  endpoint: "an endpoint",
  component: "a component",
  tool: "a tool",
  model: "a model",
  training: "a training",
  evaluation: "an evaluation",
  monitoring: "a monitoring",
  llm: "an LLM",
  prompt: "a prompt",
  database: "a database",
  queue: "a queue",
  "shared database": "a shared database",
  "shared queue": "a shared queue",
  "shared dataset": "a shared dataset",
  "shared modelRegistry": "a shared model registry",
  "shared vectorStore": "a shared vector store",
  "shared table": "a shared table",
  relation: "a relation",
  shape: "a shape",
  flow: "a flow",
  project: "a project",
};
type Kind = keyof typeof KINDS;
const ALL_KINDS = Object.keys(KINDS) as Kind[];
/** The author describes them. The others are only drawn. */
const WITH_NOTES: Kind[] = ALL_KINDS.filter((kind) => !["shape", "flow", "project"].includes(kind));
const ITEMS: Kind[] = ["endpoint", "component", "tool", "model", "training", "evaluation", "monitoring", "llm", "prompt", "database", "queue"];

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
  /** Whether it says everything by itself, as "async" does. */
  standsAlone?: true;
  /** Where it can be used. */
  on: Kind[];
  /** Why it cannot be used in this one, even so. */
  refusal?: (subject: Subject) => string | undefined;
  acceptsNotApplicable?: true;
  /** What can come after the ":", when that is known. */
  options?: (subject: Subject) => string[];
  read: (subject: Subject, value: Value, name: string) => Change;
}

/** What comes after the ":", if anything does. */
type Value = string | NotApplicable | undefined;

const WORDS: Record<string, Word> = {
  endpoint: adding("endpoint", "protocol", ["system"]),
  tool: { ...adding("tool", "description", ["system"]), acceptsNotApplicable: true },
  db: { ...adding("database", "technology", ["drawing", "system", "project"]), acceptsNotApplicable: true },
  queue: { ...adding("queue", "technology", ["drawing", "system", "project"]), acceptsNotApplicable: true },
  stack: { ...replacing("stack", textIn), acceptsNotApplicable: true, on: ["system"] },
  repo: { ...replacing("repository", textIn), on: ["system"] },
  kind: { ...replacing("kind", textIn), on: ["system", "component"], options: () => [...BOX_KINDS] },
  in: { ...replacing("input", fieldsIn), acceptsNotApplicable: true, on: ["endpoint", "tool"] },
  out: { ...replacing("output", fieldsIn), acceptsNotApplicable: true, on: ["endpoint", "tool"] },
  err: { on: ["endpoint"], acceptsNotApplicable: true, read: readError },
  auth: { ...replacing("authentication", textIn), acceptsNotApplicable: true, on: ["endpoint"] },
  entities: { ...replacing("entities", splitList), on: ["database", "shared database"] },
  topic: { takesName: true, on: ["queue", "shared queue"], read: readTopic },
  owner: {
    ...replacing("owner", ownerIn),
    acceptsNotApplicable: true,
    on: ["shared database", "shared queue", "shared dataset", "shared modelRegistry", "shared vectorStore", "shared table"],
    options: ({ diagram, kind }) =>
      kind === "shared table"
        ? diagram.elements.flatMap((element) => {
            if (isSystem(element)) {
              return [
                element.name,
                ...(element.items ?? [])
                  .filter((item) => item.type === "database" || item.type === "queue" || item.type === "component")
                  .map(({ name }) => name),
              ];
            }
            return ["database", "queue", "dataset", "modelRegistry", "vectorStore", "table"].includes(element.type)
              ? [element.name]
              : [];
          })
        : diagram.elements.filter(isSystem).map(({ name }) => name),
  },
  req: { takesName: true, on: ["system", "endpoint"], read: readRequirement },
  status: {
    ...replacing("status", (value) => value.toLowerCase()),
    on: WITH_NOTES.filter((kind) => kind !== "drawing" && kind !== "relation"),
    options: () => ["build", "change", "existing"],
  },
  protocol: { ...replacing("protocol", textIn), acceptsNotApplicable: true, on: ["relation"] },
  sync: { standsAlone: true, on: ["relation"], read: (subject) => set(subject, "sync", true) },
  async: { standsAlone: true, on: ["relation"], read: (subject) => set(subject, "sync", false) },
  timeout: { ...replacing("timeout", textIn), on: ["relation"] },
  fail: { ...replacing("onFailure", textIn), acceptsNotApplicable: true, on: ["relation"] },
  project: {
    on: ["drawing", "system", "shared database", "shared queue", "shared dataset", "shared modelRegistry", "shared vectorStore", "shared table", "shape", ...ITEMS],
    refusal: ({ kind, name }) =>
      ITEMS.includes(kind) ? `${name} is in the project of its system. Select the system to change it.` : undefined,
    options: ({ kind, diagram: { projects = [] } }) =>
      kind === "drawing" ? [] : projects.map((project) => (hasTwin(projects, project) ? project.id : project.name)),
    read: readProject,
  },
  case: {
    on: ["relation"],
    refusal: refuseCase,
    read: (subject, value) => append(subject, "scenarios", shown(value), `Add case to ${subject.name}`),
  },
  note: {
    on: WITH_NOTES,
    read: (subject, value) => append(subject, "notes", shown(value), `Add note to ${subject.name}`),
  },
  label: { ...replacing("label", textIn), on: ["flow"] },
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
    return { ok: true, ...change, source: result.source, suggestions };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, message: error.message, suggestions };
    throw error;
  }
}

function findSubject(source: string, target: Target): Subject {
  const parsed = parseDiagram(source);
  if (!parsed.ok) throw new Refusal("The diagram has errors. Correct them in the file first.");
  const { diagram } = parsed;
  if (target.kind === "diagram") return { target, kind: "drawing", name: "the diagram", fields: diagram, diagram };
  const found = findById(diagram, target.id);
  if (found?.kind !== target.kind) throw new Refusal(GONE);
  return { target, kind: kindOf(found), name: nameOf(diagram, found), fields: found.details, diagram };
}

function kindOf(found: Identified): Kind {
  if (found.kind !== "element" || found.system || isSystem(found.details)) return typeOf(found) as Kind;
  return `shared ${found.details.type}` as Kind;
}

const GONE = "What this line is about is no longer in the diagram.";

function read(subject: Subject, line: string): Change {
  if (line === "") throw new Refusal(`Type what to do to ${subject.name}.`);
  if (line.startsWith(ARROW)) return link(subject, line.slice(ARROW.length).trim());
  const step = STEP.exec(line);
  if (step) return addStep(subject, step[1]!.trim());
  if (line.startsWith("?")) {
    if (!WITH_NOTES.includes(subject.kind)) throw misplaced("?", WITH_NOTES, subject);
    const question = line.slice(1).trim();
    if (!question) throw new Refusal('Write the question after "?".');
    return append(subject, "questions", question, `Add question about ${subject.name}`);
  }

  const { word, rest, value } = split(line);
  // "note" is reserved, but not "note taker", because no name comes after it.
  const known = findWord(word);
  if (known && (known.takesName || rest === "")) {
    if (!known.on.includes(subject.kind)) throw misplaced(word, known.on, subject);
    const refusal = known.refusal?.(subject);
    if (refusal) throw new Refusal(refusal);
    if (known.standsAlone && line !== word) throw new Refusal(`Write only "${word}".`);
    if (known.takesName && !rest) throw new Refusal(`Write a name after "${word}", such as "${word} name: value".`);
    if (!known.takesName && !known.standsAlone && !value) throw new Refusal(`Write a value after "${word}:".`);
    const isNotApplicable = value.toLowerCase() === "n/a" && word !== "note";
    if (isNotApplicable && (!known.acceptsNotApplicable || (word === "owner" && subject.kind === "shared table"))) {
      throw new Refusal(`"${word}" cannot be "n/a". Write its value, or leave it out.`);
    }
    return known.read(subject, isNotApplicable ? { notApplicable: true } : value || undefined, rest);
  }
  if (!["drawing", "system", "project"].includes(subject.kind)) {
    const words = startsIn(subject).map((start) => start.trim());
    const last = words.pop()!;
    const starts = words.length > 0 ? `${words.join(", ")} or ${last}` : last;
    throw new Refusal(`${capitalize(KINDS[subject.kind])} takes only lines that start with ${starts}.`);
  }
  return readName(subject, line);
}

function misplaced(word: string, on: Kind[], { kind, name }: Subject): Refusal {
  // "a database" says enough for a shared one too.
  const places = on.filter((place) => !on.some((other) => place === `shared ${other}`));
  // More than that is for every kind of box.
  const allowed = places.length > 5 ? "a box" : places.map((place) => KINDS[place]).join(" or ");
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
    if (subject.kind !== "system") throw new Refusal("An endpoint goes in a system. Select the system first.");
    if (!isMethod) throw new Refusal(`Write the method in capital letters: ${method.toUpperCase()} ${route}`);
    if (!route.startsWith("/")) throw new Refusal(`Write the route after ${method}, starting with "/".`);
    if (more.length > 0) throw new Refusal("Write only the method and the route. The rest goes in the endpoint.");
    return add(subject, "endpoint", `${method} ${route}`);
  }

  const { head, value } = split(line);
  if (!head) throw new Refusal('Write a name before ":".');
  const isNotApplicable = value.toLowerCase() === "n/a";
  if (subject.kind !== "system") {
    return add(subject, "system", head, "stack", isNotApplicable ? { notApplicable: true } : value);
  }
  if (isNotApplicable) throw new Refusal('The responsibility of a component cannot be "n/a". Write it, or leave it out.');
  return add(subject, "component", head, "responsibility", value);
}

/** Only the integration text shows it, and that leaves out what happens inside one system. */
function refuseCase({ target, diagram }: Subject): string | undefined {
  const relation = target.kind === "relation" ? resolveRelation(diagram, target.id) : undefined;
  if (!relation || isContract(relation)) return undefined;
  return "A case is for a relation between systems or with a shared resource, and this one stays inside one system.";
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

// Shapes

/** All that comes after it is the text of the step, so that it can have a ":". */
const STEP = /^step(?![^\s:]):?(.*)$/s;

/** A new shape after a box or another shape. */
function addStep(subject: Subject, text: string): Change {
  const { target, name } = subject;
  if (!canStartFlow(target)) throw misplaced("step", BOXES, subject);
  if (!text) throw new Refusal('Write the text of the step after "step", such as "step valida estoque".');
  return {
    operations: [{ op: "addShape", shape: "rectangle", text, from: target.id }],
    summary: `Add step ${text} after ${name}`,
  };
}

const BOXES = ALL_KINDS.filter((kind) => !["drawing", "relation", "flow", "project"].includes(kind));

/** Whether an arrow can leave it, whatever is at the other end. */
function canStartFlow(target: Target): target is Extract<Target, { kind: "element" | "shape" }> {
  return target.kind === "element" || target.kind === "shape";
}

// Relations and flows

const ARROW = "->";

/** The other end of a relation or flow, as the author can write it. */
interface Destination {
  id: string;
  name: string;
  /** Its name and, if another box has the same one, its id. */
  label: string;
  isShape: boolean;
}

/** Everything in the diagram. What starts the relation is there too, because it can have the name of another box. */
function destinationsIn(diagram: Diagram): Destination[] {
  const elements = endsIn(diagram).map((end) => ({ id: endId(end), name: tidyName(endName(end)), short: undefined }));
  const shapes = (diagram.shapes ?? []).map((shape) => ({
    id: shape.id,
    name: tidyName(shape.text),
    short: tidyName(shapeName(shape)),
  }));
  const boxes = [...elements, ...shapes].map((box) => ({ ...box, shown: box.short ?? box.name }));
  const times = new Map<string, number>();
  for (const { shown } of boxes) times.set(shown, (times.get(shown) ?? 0) + 1);
  return boxes.map(({ id, name, short, shown }) => ({
    id,
    name,
    label: times.get(shown)! > 1 ? `${shown} (id ${id})` : shown,
    isShape: short !== undefined,
  }));
}

function link({ target, kind, name, diagram }: Subject, wanted: string): Change {
  if (!canStartFlow(target)) {
    const actual = kind === "drawing" ? "this line is about the drawing" : `${name} is ${KINDS[kind]}`;
    throw new Refusal(`"${ARROW}" is for a box, and ${actual}. Select where the relation starts first.`);
  }
  const all = destinationsIn(diagram);
  const origin = all.find(({ id }) => id === target.id)!;
  const others = all.filter((other) => other !== origin);
  if (others.length === 0) throw new Refusal("There is no other box to link to yet. Create it first.");
  if (!wanted) throw new Refusal(`Write where the ${origin.isShape ? "flow" : "relation"} goes after "${ARROW}", such as "${ARROW} ${others[0]!.label}".`);
  const destination = findDestination(all, origin, tidyName(wanted));
  const what = origin.isShape || destination.isShape ? "flow" : "relation";
  const links = what === "flow" ? diagram.flows : diagram.relations;
  const isRepeated = links?.some(({ from, to }) => from === origin.id && to === destination.id);
  return {
    operations: [{ op: "connect", from: origin.id, to: destination.id }],
    summary: `Add ${isRepeated ? "another " : ""}${what} ${origin.label} -> ${destination.label}`,
  };
}

/** The only one with the name. Between two of them, only the author can choose. */
function findDestination(all: Destination[], origin: Destination, wanted: string): Destination {
  const isNamed = ({ name, label }: Destination) => name === wanted || label === wanted;
  const isAlike = ({ name, label }: Destination) => [name, label].some((text) => isSameText(text, wanted));
  const isOther = (destination: Destination) => destination !== origin;
  const exact = all.filter(isNamed);
  // With the origin, because its name must not lead to another box that has it too.
  const found = exact.length > 0 ? exact : all.filter(isAlike);
  if (found.length > 1) {
    const choices = listLabels(found.filter(isOther));
    throw new Refusal(`${found.length} boxes are named ${wanted}. Choose one: ${choices}.`);
  }
  if (found[0] === origin) {
    throw new Refusal(`A ${origin.isShape ? "flow" : "relation"} links two boxes, and this one would go from ${origin.label} to itself.`);
  }
  if (found[0]) return found[0];
  const others = all.filter(isOther);
  throw new Refusal(`No box is named ${wanted}. There is: ${listLabels(likely(others, wanted))}.`);
}

/** Those with `text` in their names, starting with those that start like it, or all of them if there is none. */
function likely(destinations: Destination[], text: string): Destination[] {
  const wanted = text.toLowerCase();
  const placeOf = ({ label }: Destination) => label.toLowerCase().indexOf(wanted);
  const starting = destinations.filter((destination) => placeOf(destination) === 0);
  const containing = destinations.filter((destination) => placeOf(destination) > 0);
  const found = [...starting, ...containing];
  return found.length > 0 ? found : destinations;
}

/** The most that a sentence can have. The suggestions show the others. */
const MAX_LABELS = 6;

function listLabels(destinations: Destination[]): string {
  const labels = destinations.slice(0, MAX_LABELS).map(({ label }) => label);
  const left = destinations.length - labels.length;
  return `${labels.join(", ")}${left > 0 ? ` and ${left} more` : ""}`;
}

/** As it can be typed: the same letter can be stored in two ways, and the page shows only one of several spaces. */
function tidyName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ");
}

function isSameText(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

// What each word does

function adding(type: string, field: string, on: Kind[]): Word {
  return { takesName: true, on, read: (subject, value, name) => add(subject, type, name, field, value) };
}

function add({ target, kind, name: holder }: Subject, type: string, name: string, field?: string, value?: Value): Change {
  const isInProject = target.kind === "project";
  const details = { ...(field && value && { [field]: value }), ...(isInProject && { project: target.id }) };
  const isShared = kind !== "system" && type !== "system";
  return {
    operations: [
      { op: "add", ...(target.kind === "element" && { parent: target.id }), element: { type, name, ...details } },
    ],
    summary: `Add ${isShared ? "shared " : ""}${type} ${name}${isInProject ? ` to project ${holder}` : ""}${value ? `, with ${field} ${shown(value)}` : ""}`,
  };
}

function replacing(field: string, valueIn: (text: string, subject: Subject) => string | string[] | Field[]): Pick<Word, "read"> {
  return {
    read: (subject, value) => set(subject, field, typeof value === "string" ? valueIn(value, subject) : value!),
  };
}

/** The fields whose names in the file would not say what they are. */
const IN_WORDS: Record<string, string> = { sync: "mode", onFailure: "failure behavior" };

/** Shows what was there, because it goes away. */
function set(subject: Subject, field: string, value: string | boolean | string[] | Field[] | NotApplicable): Change {
  const { name, fields, target, diagram } = subject;
  const old = fields[field];
  const inWords = (content: unknown) => {
    const owner = field === "owner" && diagram.elements.find(({ id }) => id === content);
    return owner ? nameAmong(diagram.elements.filter(isSystem), owner) : shown(content);
  };
  const what = IN_WORDS[field] ?? field;
  const hasOld = old !== undefined && !(Array.isArray(old) && old.length === 0);
  return {
    operations: [{ op: "set", target, field, value }],
    summary: hasOld
      ? `Change ${what} of ${name} from ${inWords(old)} to ${inWords(value)}`
      : `Set ${what} of ${name} to ${inWords(value)}`,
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

/** On the drawing, a new project. On a box, its project, which is created if there is none with the name. */
function readProject({ target, kind, name, fields, diagram }: Subject, value: Value): Change {
  const wanted = shown(value);
  const { projects = [] } = diagram;
  const adding = { op: "addProject", name: wanted } as const;
  if (kind === "drawing") {
    const isRepeated = projects.some((other) => other.name === wanted);
    return { operations: [adding], summary: `Add ${isRepeated ? "another " : ""}project ${wanted}` };
  }
  const putIn = (id: string): Operation => ({ op: "set", target, field: "project", value: id });
  const old = projects.find(({ id }) => id === fields.project);
  const chosen = findNamed(projects, wanted, "projects");
  const from = old && old !== chosen ? `, out of ${nameAmong(projects, old)}` : "";
  if (chosen) {
    return { operations: [putIn(chosen.id)], summary: `Put ${name} in project ${nameAmong(projects, chosen)}${from}` };
  }
  return { operations: [adding, putIn(idOfNew(diagram, adding))], summary: `Put ${name} in new project ${wanted}${from}` };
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

function ownerIn(wanted: string, { diagram, kind }: Subject): string {
  if (kind === "shared table") return tableOwnerIn(wanted, diagram);
  const systems = diagram.elements.filter(isSystem);
  const found = findNamed(systems, wanted, "systems");
  if (found) return found.id;
  if (systems.length === 0) throw new Refusal("There is no system yet to be the owner.");
  throw new Refusal(`No system is named ${wanted}. There is: ${systems.map(({ name }) => name).join(", ")}.`);
}

function tableOwnerIn(wanted: string, diagram: Diagram): string {
  const boxes = diagram.elements.flatMap((element): { id: string; name: string }[] => {
    if (isSystem(element)) {
      const items = (element.items ?? [])
        .filter((item) => item.type === "database" || item.type === "queue" || item.type === "component")
        .map(({ id, name }) => ({ id, name }));
      return [{ id: element.id, name: element.name }, ...items];
    }
    return ["database", "queue", "dataset", "modelRegistry", "vectorStore", "table"].includes(element.type)
      ? [{ id: element.id, name: element.name }]
      : [];
  });
  const found = findNamed(boxes, wanted, "data boxes");
  if (found) return found.id;
  if (boxes.length === 0) throw new Refusal("There is no data box yet to be the owner.");
  throw new Refusal(`No data box is named ${wanted}. There is: ${boxes.map(({ name }) => name).join(", ")}.`);
}

/** By name, as the author sees it, or by id. `what` says what they are, for when the name is not enough. */
function findNamed<Any extends { id: string; name: string }>(all: Any[], wanted: string, what: string): Any | undefined {
  const exact = all.filter(({ name }) => name === wanted);
  const found = exact.length > 0 ? exact : all.filter(({ name }) => isSameText(name, wanted));
  if (found.length === 1) return found[0];
  const byId = all.find(({ id }) => id === wanted);
  if (byId || found.length === 0) return byId;
  const ids = found.map(({ id }) => id).join(", ");
  throw new Refusal(`${found.length} ${what} are named ${wanted}. Write the id of one of them: ${ids}.`);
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
  if (typeof value === "boolean") return value ? "sync" : "async"; // The only field that is one.
  if (!Array.isArray(value)) return typeof value === "string" ? value : "";
  return value.map((entry: string | Field) => (typeof entry === "string" ? entry : describeField(entry))).join(", ");
}

function describeField({ name, type, required, note }: Field): string {
  const mark = required === undefined ? "" : required ? " (required)" : " (optional)";
  return `${name}${type ? ` ${type}` : ""}${mark}${note ? ` [${note}]` : ""}`;
}

// Suggestions

/** How each line that fits there starts. */
function startsIn(subject: Subject): string[] {
  const words = Object.entries(WORDS)
    .filter(([, { on, refusal }]) => on.includes(subject.kind) && !refusal?.(subject))
    .map(([word, { takesName, standsAlone }]) => (standsAlone ? word : takesName ? `${word} ` : `${word}: `));
  return [
    ...words,
    ...(canStartFlow(subject.target) ? ["step ", `${ARROW} `] : []),
    ...(WITH_NOTES.includes(subject.kind) ? ["? "] : []),
  ];
}

function suggest(subject: Subject, typed: string): string[] {
  if (typed.startsWith(ARROW)) return suggestDestinations(subject, typed);
  const { word, rest } = split(typed);
  const known = findWord(word);
  let lines = startsIn(subject);
  if (subject.kind === "system" && typed) lines.push(...METHODS.map((method) => `${method} /`));
  if (known && typed.includes(":") && rest === "" && known.on.includes(subject.kind)) {
    const options = [...(known.options?.(subject) ?? []), ...(known.acceptsNotApplicable ? ["n/a"] : [])];
    lines = options.map((option) => `${word}: ${option}`);
  }
  const start = typed.toLowerCase();
  return lines.filter((line) => line.toLowerCase().startsWith(start) && line.length > typed.length);
}

/** Whole lines. The one that is already typed is left out. */
function suggestDestinations({ target, diagram }: Subject, typed: string): string[] {
  if (!canStartFlow(target)) return [];
  const wanted = tidyName(typed.slice(ARROW.length));
  const all = destinationsIn(diagram);
  const origin = all.find(({ id }) => id === target.id)!;
  const others = all.filter((other) => other !== origin);
  const found = likely(others, wanted);
  // All of them would be no help to finish the name of the box itself.
  if (found === others && isSameText(origin.label, wanted)) return [];
  return found
    .filter(({ label }) => label !== wanted)
    .map(({ label }) => `${ARROW} ${label}`);
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
