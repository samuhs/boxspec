import type { Diagram, SharedResource, System } from "./diagram.js";
import {
  flowTitle,
  isSystem,
  itemsOf,
  shapeName,
  type End,
  type FlowEnd,
  type Item,
  type ResolvedRelation,
} from "./resolved-diagram.js";

// What an id is, when it can be of anything: its kind, its name, its fields and the system that holds it. The check of
// a file does not use this, because it reads the file as it is, right or wrong (consistency.ts).

type Entry<List> = List extends readonly (infer One extends { id: string })[] ? One : never;
/** The lists of a diagram whose entries have an id. */
type ListName = { [Name in keyof Diagram]-?: Entry<Diagram[Name]> extends never ? never : Name }[keyof Diagram];

/** The kind of what is in each list of a diagram. A list that is missing here does not compile. */
export const KIND_OF = {
  elements: "element",
  shapes: "shape",
  projects: "project",
  flows: "flow",
  relations: "relation",
} as const satisfies Record<ListName, string>;

type OtherList = Exclude<ListName, "elements">;
const OTHER_LISTS = (Object.keys(KIND_OF) as ListName[]).filter((list): list is OtherList => list !== "elements");

/** Anything that has an id. `details` is what the diagram has about it, and `system` is the one that holds an item. */
export type Identified =
  | { kind: "element"; details: System | SharedResource; system?: undefined }
  | { kind: "element"; details: Item; system: System }
  | { [List in OtherList]: { kind: (typeof KIND_OF)[List]; details: Entry<Diagram[List]>; system?: undefined } }[OtherList];

/** Everything in a diagram that has an id. */
export function everythingIn(diagram: Diagram): Identified[] {
  return [
    ...diagram.elements.flatMap((element) => [inElement(element), ...itemsOf(element).map((item) => inElement(element, item))]),
    ...OTHER_LISTS.flatMap((list) => (diagram[list] ?? []).map((details) => inList(list, details))),
  ];
}

/** An id is unique among everything in a diagram. This goes only as far as it needs, because each key typed uses it. */
export function findById(diagram: Diagram, id: string): Identified | undefined {
  const isIt = (one: { id: string }) => one.id === id;
  for (const element of diagram.elements) {
    if (isIt(element)) return inElement(element);
    const item = itemsOf(element).find(isIt);
    if (item) return inElement(element, item);
  }
  for (const list of OTHER_LISTS) {
    const details = diagram[list]?.find(isIt);
    if (details) return inList(list, details);
  }
  return undefined;
}

function inElement(element: System | SharedResource, item?: Item): Identified {
  return item ? { kind: "element", details: item, system: element as System } : { kind: "element", details: element };
}

function inList(list: OtherList, details: Entry<Diagram[OtherList]>): Identified {
  return { kind: KIND_OF[list], details } as Identified;
}

/** Such as "endpoint", for an element, or "relation". */
export function typeOf(found: Identified) {
  return found.kind === "element" ? found.details.type : found.kind;
}

/** With both ends, for a relation or flow, and only the start of the text, for a shape. */
export function nameOf(diagram: Diagram, found: Identified): string {
  switch (found.kind) {
    case "shape":
      return shapeName(found.details);
    case "relation":
    case "flow": {
      const { details } = found;
      // The validation has already rejected ids that do not exist.
      return flowTitle({ details, from: endAt(diagram, details.from)!, to: endAt(diagram, details.to)! });
    }
    case "element":
    case "project":
      return found.details.name;
  }
}

/** What a relation or flow can have at an end, by its id. */
export function endAt(diagram: Diagram, id: string): FlowEnd | undefined {
  const found = findById(diagram, id);
  if (found?.kind === "shape") return found.details;
  if (found?.kind !== "element") return undefined;
  return found.system ? { element: found.system, item: found.details } : { element: found.details };
}

/** The relation with the id, without resolving the others. */
export function resolveRelation(diagram: Diagram, id: string): ResolvedRelation | undefined {
  const found = findById(diagram, id);
  if (found?.kind !== "relation") return undefined;
  const { details } = found;
  // The validation has already rejected any other end.
  return { details, from: endAt(diagram, details.from) as End, to: endAt(diagram, details.to) as End };
}

export function isArrow<Any extends { kind: string }>(one: Any | undefined): one is Extract<Any, { kind: "relation" | "flow" }> {
  return one?.kind === "relation" || one?.kind === "flow";
}
