import { applyOperations, type Diagram, type Operation, type Places as SavedPlaces } from "../core/index.js";
import { overlaps, type Point } from "./arrow-path.js";
import { around, frameAt, heldBy, holds, membersIn, middleOf } from "./frame-box.js";
import {
  keepingOthers,
  placeAll,
  placing,
  roomFor,
  rounded,
  roundedFrame,
  savedFrame,
  unsaved,
  type Box,
  type Places,
} from "./placement.js";

/** What the author does to a box, a shape or a frame with the mouse. A size is only for a frame. */
export interface Change {
  id: string;
  position: Point;
  size?: { width: number; height: number };
}

/** What the drawing has while the author changes it. */
export interface Outcome {
  places: Places;
  /** The projects that boxes would go to, or undefined for none, by the id of each box that would change. */
  moves: Map<string, string | undefined>;
}

/**
 * A box is in the project of the frame where the author leaves the middle of it. A frame takes what is in its
 * project along when it moves, and nothing else. One that gets another size takes the boxes without a project
 * that it covers, and leaves out those that it does not cover any more.
 */
export function outcomeOf(diagram: Diagram, places: Places, { id, position, size }: Change): Outcome {
  const { elements, shapes, frames } = places;
  const moves = new Map<string, string | undefined>();
  const frame = frames.get(id);
  if (frame && size) {
    const resized = { ...position, ...size };
    const candidates = membersIn(diagram).filter(({ project }) => project === undefined || project === id);
    const held = heldBy(resized, candidates.map((member) => [member.id, boxOf(places, member.id)]));
    for (const member of candidates) {
      const project = held.has(member.id) ? id : undefined;
      if (project !== member.project) moves.set(member.id, project);
    }
    return { places: { elements, shapes, frames: new Map([...frames, [id, resized]]) }, moves };
  }
  if (frame) {
    const [right, down] = [position.x - frame.x, position.y - frame.y];
    const own = new Set(membersIn(diagram).flatMap((member) => (member.project === id ? [member.id] : [])));
    own.add(id);
    const shift = <Any extends Box>(all: Map<string, Any>) =>
      new Map([...all].map(([key, box]) => [key, own.has(key) ? { ...box, x: box.x + right, y: box.y + down } : box]));
    return { places: { elements: shift(elements), shapes: shift(shapes), frames: shift(frames) }, moves };
  }
  // It may be gone, with a key or in another window, while it is still in the hand.
  const box = elements.get(id) ?? shapes.get(id);
  if (!box) return { places, moves };
  const move = <Any extends Box>(all: Map<string, Any>) => {
    const box = all.get(id);
    return box ? new Map([...all, [id, { ...box, ...position }]]) : all;
  };
  const moved = { elements: move(elements), shapes: move(shapes), frames };
  const current = membersIn(diagram).find((member) => member.id === id)?.project;
  const next = frameAt(frames, middleOf({ ...box, ...position }), current);
  if (next !== current) moves.set(id, next);
  return { places: moved, moves };
}

/** What to do when the author ends such a change, as one step to undo. */
export function changing(diagram: Diagram, change: Change): Operation[] {
  const { id, position, size } = change;
  const places = placeAll(diagram);
  if (![places.elements, places.shapes, places.frames].some((all) => all.has(id))) return [];
  const { places: after, moves } = outcomeOf(diagram, places, change);
  const joins = [...moves].map(([box, project]) => joining(diagram, box, project));
  const frame = places.frames.get(id);
  if (!frame) return [...placing(diagram, id, { position }), ...joins];

  // Of one that was drawn bigger than the author left it, only the place changes.
  const saved = savedFrame(diagram, id) ?? frame;
  const [right, down] = [position.x - frame.x, position.y - frame.y];
  const own = { [id]: roundedFrame(size ? { ...position, ...size } : { ...saved, x: saved.x + right, y: saved.y + down }) };
  const members = size ? [] : membersIn(diagram).filter(({ project }) => project === id);
  const along = Object.fromEntries(members.map((member) => [member.id, rounded(boxOf(after, member.id))]));
  return [
    { op: "place", layout: own },
    ...(members.length > 0 ? [{ op: "place", layout: along } as const] : []),
    ...keepingOthers(diagram, places, { ...own, ...along }),
    ...joins,
  ];
}

function joining(diagram: Diagram, id: string, project: string | undefined): Operation {
  const kind = diagram.shapes?.some((shape) => shape.id === id) ? "shape" : "element";
  const target = { kind, id } as const;
  if (project === undefined) return { op: "clear", target, field: "project" };
  return { op: "set", target, field: "project", value: project };
}

function boxOf({ elements, shapes }: Places, id: string): Box {
  return (elements.get(id) ?? shapes.get(id))!;
}

/**
 * What goes along with a change of projects that was not made with the mouse, in the same step. Everything stays
 * where it is, but a box that goes to a project goes to its frame. A new frame takes the boxes without a project
 * that it covers, as one that is dropped over them does.
 */
export function withFrames(source: string, operations: Operation[]): Operation[] {
  const isAboutProjects = operations.some(
    (operation) =>
      operation.op === "addProject" ||
      ((operation.op === "set" || operation.op === "clear") && operation.field === "project") ||
      (operation.op === "remove" && operation.target.kind === "project"),
  );
  const isRemoval = operations.some(({ op }) => op === "remove");
  if (!isAboutProjects && !isRemoval) return operations;
  const done = applyOperations(source, operations);
  if (!done.ok || done.source === source) return operations;
  const before: Diagram = JSON.parse(source);
  if (!isAboutProjects) return [...operations, ...keepingEmptied(before, JSON.parse(done.source))];
  const after: Diagram = JSON.parse(done.source);
  const places = placeAll(before);
  const old = new Map(membersIn(before).map(({ id, project }) => [id, project]));
  const isLeft = (id: string) => [...membersIn(after), ...(after.projects ?? [])].some((other) => other.id === id);
  const isPlaced = (id: string) =>
    operations.some((operation) => operation.op === "place" && Object.hasOwn(operation.layout, id));
  const own: SavedPlaces = Object.fromEntries(unsaved(before, places).filter(([id]) => isLeft(id) && !isPlaced(id)));
  const now = (): Diagram => ({ ...after, layout: { ...after.layout, ...own } });

  for (const { id, project } of membersIn(after)) {
    const frame = project === undefined ? undefined : places.frames.get(project);
    // With the mouse, the author has just chosen where the box or the frame is.
    if (!frame || !old.has(id) || project === old.get(id) || isPlaced(id) || isPlaced(project!)) continue;
    const box = boxOf(places, id);
    if (holds(frame, box)) continue;
    const { elements, shapes } = placeAll(now());
    const others = new Map<string, Box>([...elements, ...shapes].filter(([other]) => other !== id));
    own[id] = rounded(roomFor(now(), others).inside(project!, box));
  }

  const joins: Operation[] = [];
  for (const { id } of after.projects ?? []) {
    if (before.projects?.some((project) => project.id === id)) continue;
    // Around a box that is over the frame of another project, it would be inside that one. The box goes out first.
    for (const member of membersIn(after)) {
      if (member.project !== id || !old.has(member.id) || isPlaced(id) || isPlaced(member.id)) continue;
      const { elements, shapes, frames } = placeAll(now());
      const box = boxOf({ elements, shapes, frames }, member.id);
      const isApart = ![...frames].some(([other, frame]) => other !== id && overlaps(frame, around([box])!));
      if (isApart) continue;
      const others = new Map<string, Box>([...elements, ...shapes].filter(([other]) => other !== member.id));
      own[member.id] = rounded(roomFor(now(), others).clear(box, "right", id));
    }
    const all = placeAll(now());
    const frame = roundedFrame(savedFrame(after, id) ?? all.frames.get(id)!);
    if (!isPlaced(id)) own[id] = frame;
    const candidates = membersIn(after).filter(({ project }) => project === undefined || project === id);
    const held = heldBy(frame, candidates.map((member) => [member.id, boxOf(all, member.id)]));
    const free = candidates.filter((member) => member.project === undefined && held.has(member.id));
    joins.push(...free.map((member) => joining(after, member.id, id)));
  }
  return [...operations, ...joins, ...(Object.keys(own).length > 0 ? [{ op: "place", layout: own } as const] : [])];
}

/** The frame of a project that loses all its boxes stays where it was around them. */
function keepingEmptied(before: Diagram, after: Diagram): Operation[] {
  const hasBoxes = (diagram: Diagram, id: string) => membersIn(diagram).some(({ project }) => project === id);
  const emptied = (after.projects ?? []).filter(({ id }) => hasBoxes(before, id) && !hasBoxes(after, id));
  const left = emptied.filter(({ id }) => !savedFrame(after, id));
  if (left.length === 0) return [];
  const { frames } = placeAll(before);
  return [{ op: "place", layout: Object.fromEntries(left.map(({ id }) => [id, roundedFrame(frames.get(id)!)])) }];
}
