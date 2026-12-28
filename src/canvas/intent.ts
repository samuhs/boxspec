import {
  applyOperations,
  drawnOf,
  endAt,
  findById,
  idOfNew,
  isShape,
  isSystem,
  withEntries,
  type Adding,
  type Diagram,
  type Operation,
  type Places as SavedPlaces,
  type System,
} from "../core/index.js";
import { middleOf, overlaps, type Box, type Point, type Size } from "./box.js";
import { around, frameAt, heldBy, holds, membersIn, roomFor, savedFrame } from "./frame-box.js";
import { isCollapsed, placeAll, sizeOfNew, type Places } from "./placement.js";

/** A box, a shape or a frame that the author has in the hand, and where it is. A size is only for a frame. */
export interface Move {
  id: string;
  position: Point;
  size?: Size;
}

/**
 * What the author wants. Operations say what the diagram has, however they were asked for, and nothing about
 * where it goes. What is done in the drawing itself has a name.
 */
export type Intent =
  | Operation[]
  | ({ act: "move" } & Move)
  | { act: "collapse"; id: string; isCollapsed: boolean }
  /** All of it again, also what the author placed. */
  | { act: "arrange" }
  /** Something new, with its middle at a point. */
  | { act: "drop"; adding: Adding; middle: Point };

/**
 * All that has to be done for an intent, as one step to undo. What the author did not touch stays where it is, also
 * if it has no saved place: that is chosen by what is around it, so it is saved before something else changes.
 */
export function stepOf(source: string, intent: Intent): Operation[] {
  const diagram: Diagram = JSON.parse(source);
  if (Array.isArray(intent)) {
    // What is new must be seen, and the system that opens for it stays where it is.
    const closed = systemToOpen(diagram, intent);
    const opening = closed ? collapsing(diagram, closed.id, false) : [];
    return holding(source, diagram, withProjects(source, diagram, [...opening.map(placing), ...intent], entriesOf(opening)));
  }
  switch (intent.act) {
    case "move":
      return moving(diagram, intent);
    case "collapse":
      return collapsing(diagram, intent.id, intent.isCollapsed).map(placing);
    case "arrange":
      return arranging(diagram);
    case "drop":
      return dropping(source, diagram, intent.adding, intent.middle);
  }
}

/**
 * What has no saved place gets one from what is around it, so a box or an arrow more could move all the others in front
 * of the author. When that would happen, they are saved where they are.
 */
function holding(source: string, before: Diagram, operations: Operation[]): Operation[] {
  const free = unsaved(before);
  if (free.length === 0) return operations;
  const done = applyOperations(source, operations);
  if (!done.ok || done.source === source) return operations;
  const after: Diagram = JSON.parse(done.source);
  const places = placeAll(after);
  const now = new Map<string, Box>([...places.elements, ...places.shapes, ...places.frames]);
  // Those that the operations placed are where the author wants them.
  const staying = free.filter(([id]) => now.has(id) && !drawnOf(after, id).position);
  const isMoved = ([id, { x, y }]: (typeof staying)[number]) => {
    const own = rounded(now.get(id)!);
    return own.x !== x || own.y !== y;
  };
  return staying.some(isMoved) ? [...operations, placing(Object.fromEntries(staying))] : operations;
}

/** The drawing while the author has something in the hand, as it would be if they left it there. */
export interface Outcome {
  places: Places;
  /** Of each box and shape. */
  projects: Map<string, string | undefined>;
  /** The boxes in no project that are over a frame all the same. */
  strays: Set<string>;
  /** The project that the box in the hand would go to, if it is not in it yet. */
  joined: string | undefined;
}

/**
 * A box is in the project of the frame where the author leaves the middle of it. A frame takes what is in its
 * project along when it moves, and nothing else. One that gets another size takes what `takenBy` says.
 */
export function outcomeOf(diagram: Diagram, move?: Move): Outcome {
  const before = placeAll(diagram);
  const members = membersIn(diagram);
  const projects = new Map(members.map(({ id, project }) => [id, project]));
  const places = move ? placesAfter(diagram, before, move) : before;
  const frame = move && before.frames.get(move.id);
  const box = move && boxOf(places, move.id);
  let joined: string | undefined;
  if (frame && move.size) {
    for (const [id, project] of takenBy(diagram, places, move.id, places.frames.get(move.id)!)) projects.set(id, project);
  } else if (box) {
    const own = projects.get(move.id);
    const project = frameAt(places.frames, middleOf(box), own);
    projects.set(move.id, project);
    if (project !== own) joined = project;
  }
  const isOver = (id: string) => frameAt(places.frames, middleOf(boxOf(places, id)!)) !== undefined;
  const strays = new Set(members.flatMap(({ id }) => (projects.get(id) === undefined && isOver(id) ? [id] : [])));
  return { places, projects, strays, joined };
}

/** The project that something new would be in, with its middle at a point. */
export function projectAt(diagram: Diagram, point: Point): string | undefined {
  return diagram.projects?.length ? frameAt(placeAll(diagram).frames, point) : undefined;
}

/** Where everything would be. What is in the hand may be gone, with a key or in another window: then nothing moves. */
function placesAfter(diagram: Diagram, { elements, shapes, frames }: Places, { id, position, size }: Move): Places {
  const frame = frames.get(id);
  if (frame && size) return { elements, shapes, frames: new Map([...frames, [id, { ...position, ...size }]]) };
  const from = frame ?? boxOf({ elements, shapes }, id);
  if (!from) return { elements, shapes, frames };
  const [right, down] = [position.x - from.x, position.y - from.y];
  const along = new Set(idsIn(diagram, id));
  const shift = <Any extends Box>(all: Map<string, Any>) =>
    new Map(
      [...all].map(([key, box]) => {
        if (key === id) return [key, { ...box, ...position }];
        return [key, along.has(key) ? { ...box, x: box.x + right, y: box.y + down } : box];
      }),
    );
  return { elements: shift(elements), shapes: shift(shapes), frames: shift(frames) };
}

/**
 * What a frame takes and leaves out, by the id of each box that changes project: it takes those without a project
 * that it covers, and leaves out its own that it does not cover.
 */
function takenBy(diagram: Diagram, places: Places, id: string, frame: Box): Map<string, string | undefined> {
  const candidates = membersIn(diagram).filter(({ project }) => project === undefined || project === id);
  const held = heldBy(frame, candidates.map((box) => [box.id, boxOf(places, box.id)!]));
  const next = candidates.map((box) => ({ ...box, next: held.has(box.id) ? id : undefined }));
  return new Map(next.filter((box) => box.next !== box.project).map((box) => [box.id, box.next]));
}

function moving(diagram: Diagram, move: Move): Operation[] {
  const { id, position, size } = move;
  const before = placeAll(diagram);
  const frame = before.frames.get(id);
  if (!frame && !boxOf(before, id)) return [];
  const { places, projects } = outcomeOf(diagram, move);
  const joins = membersIn(diagram).flatMap((box) => {
    const project = projects.get(box.id);
    return project === box.project ? [] : [joining(diagram, box.id, project)];
  });
  if (!frame) return [...saving(diagram, { [id]: rounded(position) }).map(placing), ...joins];

  // Of one that was drawn bigger than the author left it, only the place changes.
  const saved = savedFrame(diagram, id) ?? frame;
  const [right, down] = [position.x - frame.x, position.y - frame.y];
  const own = roundedBox(size ? { ...position, ...size } : { ...saved, x: saved.x + right, y: saved.y + down });
  const along = Object.fromEntries((size ? [] : idsIn(diagram, id)).map((box) => [box, rounded(boxOf(places, box)!)]));
  return [...saving(diagram, { [id]: own }, along).map(placing), ...joins];
}

/** A position that the author wrote stays as it is. */
function collapsing(diagram: Diagram, id: string, isCollapsed: boolean): SavedPlaces[] {
  const position = drawnOf(diagram, id).position ?? rounded(boxOf(placeAll(diagram), id)!);
  return saving(diagram, { [id]: { ...position, collapsed: isCollapsed } });
}

/** Saves the places that the page would choose. Without any saved place, they are what is drawn already. */
function arranging(diagram: Diagram): Operation[] {
  const all = [...membersIn(diagram), ...(diagram.projects ?? [])].map(({ id }) => id);
  if (!all.some((id) => drawnOf(diagram, id).position)) return [];
  const layout = Object.entries(diagram.layout ?? {}).map(([id, entry]) => {
    const { x, y, width, height, ...others } = Object(entry);
    return [id, others];
  });
  return [placing(Object.fromEntries(unsaved({ ...diagram, layout: Object.fromEntries(layout) })))];
}

function dropping(source: string, diagram: Diagram, adding: Adding, middle: Point): Operation[] {
  const { width, height } = sizeOfNew(diagram, adding);
  const corner = { x: middle.x - width / 2, y: middle.y - height / 2 };
  const id = idOfNew(diagram, adding);
  if (adding.op !== "addProject") return [adding, ...saving(diagram, { [id]: rounded(corner) }).map(placing)];
  const own = { [id]: roundedBox({ ...corner, width, height }) };
  return withProjects(source, diagram, [adding, placing(own)], own);
}

/** The places that the author chose, and then those of everything that has none, as it is now. */
function saving(diagram: Diagram, ...chosen: SavedPlaces[]): SavedPlaces[] {
  const own = entriesOf(chosen);
  const others = unsaved(diagram).filter(([id]) => !Object.hasOwn(own, id));
  const all = others.length > 0 ? [{ ...own, ...Object.fromEntries(others) }] : [];
  return [...chosen.filter((places) => Object.keys(places).length > 0), ...all];
}

/** What the author did not place, as it is now. */
function unsaved(diagram: Diagram): [string, SavedPlaces[string]][] {
  const { elements, shapes, frames } = placeAll(diagram);
  const all: [string, SavedPlaces[string]][] = [
    ...[...elements, ...shapes].map(([id, box]): [string, Point] => [id, rounded(box)]),
    ...[...frames].map(([id, frame]): [string, Box] => [id, roundedBox(frame)]),
  ];
  return all.filter(([id]) => !drawnOf(diagram, id).position);
}

/**
 * Operations that may change who is in which project, with what comes from it: a box that goes to a project goes to
 * its frame, a new frame takes what it covers, and one that loses all its boxes stays where it was around them.
 * `chosen` has the places that the operations already give.
 */
function withProjects(source: string, before: Diagram, operations: Operation[], chosen: SavedPlaces): Operation[] {
  const isAboutProjects = operations.some(
    (operation) =>
      operation.op === "addProject" ||
      ((operation.op === "set" || operation.op === "clear") && operation.field === "project") ||
      (operation.op === "remove" && operation.target.kind === "project"),
  );
  if (!isAboutProjects && !operations.some(({ op }) => op === "remove")) return operations;
  const done = applyOperations(source, operations);
  if (!done.ok || done.source === source) return operations;
  const after: Diagram = JSON.parse(done.source);
  const [old, members] = [membersIn(before), membersIn(after)];
  const isIn = (all: { id: string }[] | undefined, wanted: string) => all?.some(({ id }) => id === wanted) ?? false;
  const isEmptied = (id: string) =>
    isIn(after.projects, id) && old.some(({ project }) => project === id) && !members.some(({ project }) => project === id);

  // Of a removal alone, only the frames that it leaves empty are saved.
  const staying = unsaved(before).filter(([id]) => (isAboutProjects ? isIn(members, id) || isIn(after.projects, id) : isEmptied(id)));
  const own = Object.fromEntries(staying.filter(([id]) => !Object.hasOwn(chosen, id)));
  let now = withEntries(after, own);
  const put = (id: string, place: Point | Box) => {
    own[id] = place;
    now = withEntries(after, own);
  };
  /** What is around a box, for it to find another place. */
  const roomAround = (wanted: string) => {
    const { elements, shapes } = placeAll(now);
    return roomFor(now, new Map<string, Box>([...elements, ...shapes].filter(([id]) => id !== wanted)));
  };

  const places = placeAll(before);
  for (const { id, project } of members) {
    const frame = project === undefined ? undefined : places.frames.get(project);
    const last = old.find((box) => box.id === id);
    if (!frame || !last || project === last.project || Object.hasOwn(chosen, id)) continue;
    const box = boxOf(places, id)!;
    if (!holds(frame, box)) put(id, rounded(roomAround(id).inside(project!, box)));
  }

  const joins: Operation[] = [];
  for (const { id } of after.projects ?? []) {
    if (isIn(before.projects, id)) continue;
    // Around a box that is over the frame of another project, it would be inside that one. The box goes out first.
    for (const member of members) {
      if (member.project !== id || !isIn(old, member.id) || Object.hasOwn(chosen, member.id)) continue;
      const all = placeAll(now);
      const box = boxOf(all, member.id)!;
      const isApart = ![...all.frames].some(([other, frame]) => other !== id && overlaps(frame, around([box])!));
      if (!isApart) put(member.id, rounded(roomAround(member.id).clear(box, "right", id)));
    }
    const all = placeAll(now);
    const frame = roundedBox(savedFrame(after, id) ?? all.frames.get(id)!);
    if (!Object.hasOwn(chosen, id)) put(id, frame);
    const taken = takenBy(after, all, id, frame);
    joins.push(...[...taken].flatMap(([box, project]) => (project === undefined ? [] : [joining(after, box, project)])));
  }
  return [...operations, ...joins, ...(Object.keys(own).length > 0 ? [placing(own)] : [])];
}

/** The collapsed system that would hide what the operations create: an item, or a relation that stays inside it. */
function systemToOpen(diagram: Diagram, operations: Operation[]): System | undefined {
  const has = (system: System, id: string) => {
    const end = endAt(diagram, id);
    return end !== undefined && !isShape(end) && end.element === system;
  };
  return diagram.elements.filter(isSystem).find(
    (system) =>
      isCollapsed(diagram, system) &&
      operations.some(
        (operation) =>
          (operation.op === "add" && operation.parent === system.id) ||
          (operation.op === "connect" && has(system, operation.from) && has(system, operation.to)),
      ),
  );
}

function placing(layout: SavedPlaces): Operation {
  return { op: "place", layout };
}

/** Puts a box or a shape in a project, or in none. */
export function joining(diagram: Diagram, id: string, project: string | undefined): Operation {
  const kind = findById(diagram, id)?.kind === "shape" ? "shape" : "element";
  const target = { kind, id } as const;
  if (project === undefined) return { op: "clear", target, field: "project" };
  return { op: "set", target, field: "project", value: project };
}

function idsIn(diagram: Diagram, project: string): string[] {
  return membersIn(diagram).flatMap((box) => (box.project === project ? [box.id] : []));
}

function entriesOf(all: SavedPlaces[]): SavedPlaces {
  return Object.fromEntries(all.flatMap((places) => Object.entries(places)));
}

function boxOf({ elements, shapes }: Pick<Places, "elements" | "shapes">, id: string): Box | undefined {
  return elements.get(id) ?? shapes.get(id);
}

function rounded({ x, y }: Point): Point {
  return { x: Math.round(x), y: Math.round(y) };
}

function roundedBox({ width, height, ...point }: Box): Box {
  return { ...rounded(point), width: Math.round(width), height: Math.round(height) };
}
