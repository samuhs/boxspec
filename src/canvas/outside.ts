import { applyOperations, entryOf, everythingIn, findById, type Diagram, type Operation, type Target } from "../core/index.js";

// What changed in the file outside this page, and whether what the author did over the older file still fits.

/** What came from outside. */
export interface Arrived {
  /** The ids of the boxes that are new or different, for the author to notice them. */
  changed: ReadonlySet<string>;
  /** Of those, the new ones. */
  added: ReadonlySet<string>;
  summary: string;
}

const asJson = (value: unknown) => JSON.stringify(value) ?? "";

/** What is written about each box and arrow, without the items of a system. */
function written(diagram: Diagram): Map<string, { text: string; isArrow: boolean }> {
  return new Map(
    everythingIn(diagram).map(({ kind, details }) => {
      const { items, ...own } = details as { id: string; items?: unknown };
      return [own.id, { text: asJson(own), isArrow: kind === "relation" || kind === "flow" }];
    }),
  );
}

/** A box that only has another place or look is not one of these. */
export function arrivedIn(before: Diagram, now: Diagram): Arrived {
  const [old, all] = [written(before), written(now)];
  const isNew = [...all].filter(([id]) => !old.has(id));
  const isDifferent = [...all].filter(([id, { text }]) => old.has(id) && old.get(id)!.text !== text);
  const gone = [...old.keys()].filter((id) => !all.has(id));
  const boxes = (some: typeof isNew) => some.flatMap(([id, { isArrow }]) => (isArrow ? [] : [id]));
  const counts = [
    [isNew.length, "new"],
    [isDifferent.length, "changed"],
    [gone.length, "removed"],
  ].flatMap(([count, what]) => (count ? [`${count} ${what}`] : []));
  return {
    changed: new Set(boxes([...isNew, ...isDifferent])),
    added: new Set(boxes(isNew)),
    summary: `Changed outside this page${counts.length > 0 ? `: ${counts.join(", ")}` : ""}.`,
  };
}

/**
 * Whether steps that were made over `before` can be done over `now` without touching anything that is different there.
 * When in doubt it says no, and the author decides.
 */
export function fitsOver(before: string, now: string, steps: Operation[][]): boolean {
  const [old, current]: [Diagram, Diagram] = [JSON.parse(before), JSON.parse(now)];
  if (!steps.flat().every((operation) => isUntouched(old, current, operation))) return false;
  let [first, second] = [before, now];
  for (const operations of steps) {
    const [wanted, done] = [applyOperations(first, operations), applyOperations(second, operations)];
    if (!wanted.ok || !done.ok) return false;
    // With another id, the steps that follow would be about what someone else created.
    if (asJson(wanted.created) !== asJson(done.created)) return false;
    [first, second] = [wanted.source, done.source];
  }
  return true;
}

/** Whether what the operation replaces or removes is the same in both. */
function isUntouched(old: Diagram, now: Diagram, operation: Operation): boolean {
  const isSame = (read: (diagram: Diagram) => unknown) => asJson(read(old)) === asJson(read(now));
  switch (operation.op) {
    case "set":
    case "clear": {
      const { target, field } = operation;
      return isThereAsBefore(old, now, target) && isSame((diagram) => valuesOf(diagram, target)?.[field]);
    }
    case "style": {
      const { target, style } = operation;
      if (target.kind === "diagram") return false;
      const { id } = target;
      return isThereAsBefore(old, now, target) && Object.keys(style).every((field) => isSame((diagram) => entryOf(diagram, id)[field]));
    }
    case "remove": {
      const { target } = operation;
      return isSame((diagram) => valuesOf(diagram, target)) && isSame((diagram) => linksOf(diagram, target));
    }
    case "place":
      return Object.keys(operation.layout).every((id) => isSame((diagram) => entryOf(diagram, id)));
    case "add":
    case "addShape":
    case "addProject":
    case "connect":
      return true;
  }
}

/** Neither gone nor, for what an earlier step creates, already there. */
function isThereAsBefore(old: Diagram, now: Diagram, target: Target): boolean {
  return (valuesOf(old, target) === undefined) === (valuesOf(now, target) === undefined);
}

function valuesOf(diagram: Diagram, target: Target): Record<string, unknown> | undefined {
  if (target.kind === "diagram") return diagram;
  return findById(diagram, target.id)?.details as Record<string, unknown> | undefined;
}

/** The arrows that go away with something, and what is owned by it or in it. */
function linksOf(diagram: Diagram, target: Target): unknown {
  if (target.kind === "diagram") return diagram;
  const { items = [] } = (valuesOf(diagram, target) ?? {}) as { items?: { id: string }[] };
  const ids = new Set([target.id, ...items.map(({ id }) => id)]);
  return everythingIn(diagram).flatMap(({ details }) => {
    const { from, to, owner, project } = details as { from?: string; to?: string; owner?: string; project?: string };
    return [from, to, owner, project].some((id) => id !== undefined && ids.has(id)) ? [details] : [];
  });
}
