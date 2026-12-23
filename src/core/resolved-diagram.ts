import type {
  Component,
  Database,
  Diagram,
  Endpoint,
  Queue,
  Relation,
  SharedResource,
  Status,
  System,
  Tool,
} from "./diagram.js";

export type Item = Endpoint | Component | Tool | Database | Queue;

/** One end of a relation: a whole system, an item inside it, or a shared resource. */
export interface End {
  element: System | SharedResource;
  item?: Item;
}

export function isSystem(element: System | SharedResource): element is System {
  return element.type === "system";
}

/** What an end is, unless it is a whole system. */
export function partAt({ element, item }: End): Item | undefined {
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
  return diagram.elements.flatMap((element) => {
    const items = isSystem(element) ? (element.items ?? []) : [];
    return [{ element }, ...items.map((item) => ({ element, item }))];
  });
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
  return from.element !== to.element;
}

export function isDatabaseOrQueue(item: Item): item is Database | Queue {
  return item.type === "database" || item.type === "queue";
}

/** For itself and for the shared resources it owns. */
export function isResponsible(system: System, element: System | SharedResource): boolean {
  return isSystem(element) ? element === system : element.owner === system.id;
}

export function elementStatus(element: System | SharedResource): Status {
  return element.status ?? "build";
}

export function itemStatus(item: Item, system: System): Status {
  return item.status ?? elementStatus(system);
}

export function endStatus({ element, item }: End): Status {
  return item && isSystem(element) ? itemStatus(item, element) : elementStatus(element);
}
