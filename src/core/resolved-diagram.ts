import type {
  Component,
  Database,
  Diagram,
  DiagramElement,
  Endpoint,
  Evaluation,
  ExperimentBox,
  Flow,
  GenericShape,
  Llm,
  Project,
  Model,
  Monitoring,
  Prompt,
  Queue,
  Relation,
  SharedResource,
  Status,
  System,
  Tool,
  Training,
} from "./diagram.js";
import { isExperimentType } from "./diagram.js";
import { shorten } from "./text.js";

export type Item = Endpoint | Component | Tool | Model | Training | Evaluation | Monitoring | Llm | Prompt | Database | Queue;

/** One end of a relation: a whole system, an item inside it, a shared resource, or an experiment box. */
export interface End {
  element: DiagramElement;
  item?: Item;
}

export function isSystem(element: DiagramElement): element is System {
  return element.type === "system";
}

export function isExperimentBox(element: DiagramElement): element is ExperimentBox {
  return isExperimentType(element.type);
}

export function isSharedResource(element: DiagramElement): element is SharedResource {
  return !isSystem(element) && !isExperimentBox(element);
}

/** Only a system has them. */
export function itemsOf(element: DiagramElement): Item[] {
  return isSystem(element) ? (element.items ?? []) : [];
}

/** What an end is, unless it is a whole system. */
export function partAt({ element, item }: End): Item | SharedResource | ExperimentBox | undefined {
  return isSystem(element) ? item : element;
}

/** A relation with its two ends, instead of their ids. */
export interface ResolvedRelation {
  details: Relation;
  from: End;
  to: End;
}

/** Everything that a relation can link. */
export function endsIn(diagram: Diagram): End[] {
  return diagram.elements.flatMap((element) => [{ element }, ...itemsOf(element).map((item) => ({ element, item }))]);
}

export function resolveRelations(diagram: Diagram): ResolvedRelation[] {
  const ends = new Map(endsIn(diagram).map((end) => [endId(end), end]));
  // The validation has already rejected ids that do not exist.
  return (diagram.relations ?? []).map((relation) => ({
    details: relation,
    from: ends.get(relation.from)!,
    to: ends.get(relation.to)!,
  }));
}

/** One end of a flow: a shape, or anything that a relation can link. */
export type FlowEnd = GenericShape | End;

/** A flow with its two ends, instead of their ids. */
export interface ResolvedFlow {
  details: Flow;
  from: FlowEnd;
  to: FlowEnd;
}

export function isShape(end: FlowEnd): end is GenericShape {
  return "shape" in end;
}

/** What a shape is called in a sentence: the start of its text. */
export function shapeName({ text }: GenericShape): string {
  return shorten(text);
}

export function flowEndName(end: FlowEnd): string {
  return isShape(end) ? shapeName(end) : endName(end);
}

export function flowTitle({ from, to }: ResolvedFlow): string {
  return `${flowEndName(from)} -> ${flowEndName(to)}`;
}

export function resolveFlows(diagram: Diagram): ResolvedFlow[] {
  const ends = new Map<string, FlowEnd>([
    ...endsIn(diagram).map((end) => [endId(end), end] as const),
    ...(diagram.shapes ?? []).map((shape) => [shape.id, shape] as const),
  ]);
  // The validation has already rejected ids that do not exist.
  return (diagram.flows ?? []).map((flow) => ({ details: flow, from: ends.get(flow.from)!, to: ends.get(flow.to)! }));
}

export function endId({ element, item }: End): string {
  return (item ?? element).id;
}

export function endName({ element, item }: End): string {
  return item ? `${element.name} ${item.name}` : element.name;
}

export function relationTitle({ from, to }: ResolvedRelation): string {
  return `${endName(from)} -> ${endName(to)}`;
}

export function isContract({ from, to }: ResolvedRelation): boolean {
  if (isExperimentBox(from.element) || isExperimentBox(to.element)) return false;
  return from.element !== to.element;
}

export function isDatabaseOrQueue(item: Item | SharedResource | ExperimentBox): item is Database | Queue {
  return item.type === "database" || item.type === "queue";
}

/** A database, a queue, an ML shared resource or an experiment box is used directly, without an endpoint. */
export function isDirectlyUsed(part: Item | SharedResource | ExperimentBox): boolean {
  return (
    isDatabaseOrQueue(part) ||
    part.type === "dataset" ||
    part.type === "modelRegistry" ||
    part.type === "vectorStore" ||
    part.type === "table" ||
    isExperimentType(part.type)
  );
}

/** The one that a system, a shared resource or a shape says that it is in. */
export function projectOf(diagram: Diagram, { project }: { project?: unknown }): Project | undefined {
  return diagram.projects?.find(({ id }) => id === project);
}

/** What can have the same name as another one, and then only the id tells them apart. */
export interface Named {
  id: string;
  name: string;
}

export function hasTwin(all: Named[], one: Named): boolean {
  return all.some((other) => other.id !== one.id && other.name === one.name);
}

/** The name and, if another one has the same, the id. */
export function nameAmong(all: Named[], one: Named): string {
  return hasTwin(all, one) ? `${one.name} (id ${one.id})` : one.name;
}

/** The project of a system, shared resource or shape, as it is shown. */
export function projectName(diagram: Diagram, box: { project?: unknown }): string | undefined {
  const project = projectOf(diagram, box);
  return project && nameAmong(diagram.projects!, project);
}

/** The name of an element or of an item, by id. */
export function nameOfId(diagram: Diagram, id: string | undefined): string | undefined {
  if (!id) return undefined;
  for (const element of diagram.elements) {
    if (element.id === id) return element.name;
    const item = itemsOf(element).find((other) => other.id === id);
    if (item) return item.name;
  }
  return undefined;
}

/** The system that answers for a table owner: the system itself, the system of an item, or the owner of a shared data box. */
export function systemOfTableOwner(diagram: Diagram, ownerId: string | undefined): System | undefined {
  if (!ownerId) return undefined;
  for (const element of diagram.elements) {
    if (element.id === ownerId) {
      if (isSystem(element)) return element;
      if (isSharedResource(element) && typeof element.owner === "string") {
        return diagram.elements.filter(isSystem).find((system) => system.id === element.owner);
      }
      return undefined;
    }
    if (isSystem(element) && (element.items ?? []).some((item) => item.id === ownerId)) return element;
  }
  return undefined;
}

/** For itself and for the shared resources it owns. A table can name a data box, and then the system of that box. */
export function isResponsible(system: System, element: DiagramElement, diagram?: Diagram): boolean {
  if (isSystem(element)) return element === system;
  if (isExperimentBox(element)) return false;
  if (element.owner === system.id) return true;
  if (element.type === "table" && diagram) return systemOfTableOwner(diagram, element.owner)?.id === system.id;
  return false;
}

export function elementStatus(element: DiagramElement): Status {
  return element.status ?? "build";
}

export function itemStatus(item: Item, system: System): Status {
  return item.status ?? elementStatus(system);
}

export function endStatus({ element, item }: End): Status {
  return item && isSystem(element) ? itemStatus(item, element) : elementStatus(element);
}
