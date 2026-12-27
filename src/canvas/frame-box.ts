import { drawnOf, type Diagram } from "../core/index.js";
import { middleOf, overlaps, union, type Box, type Point, type Size } from "./box.js";

/** Between the frame of a project and what is in it: the name goes at the top, and the tags of the shapes below them. */
export const FRAME_ROOM = { side: 24, top: 52, bottom: 34 };
/** Of a frame that the author did not size yet, with nothing in it. */
export const NEW_FRAME = { width: 520, height: 320 };
export const LEAST_FRAME = { width: 180, height: 110 };

/** A frame around boxes, or undefined without any. */
export function around(boxes: Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const left = Math.min(...boxes.map(({ x }) => x)) - FRAME_ROOM.side;
  const top = Math.min(...boxes.map(({ y }) => y)) - FRAME_ROOM.top;
  const right = Math.max(...boxes.map(({ x, width }) => x + width)) + FRAME_ROOM.side;
  const bottom = Math.max(...boxes.map(({ y, height }) => y + height)) + FRAME_ROOM.bottom;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Whether the middle of a box is in a frame, which is what counts to be in its project. */
export function holds(frame: Box, box: Box): boolean {
  return hasPoint(frame, middleOf(box));
}

/** The project whose frame has a point in it. Where frames overlap, `own` if it is one of them, or the smallest one. */
export function frameAt(frames: Map<string, Box>, point: Point, own?: string): string | undefined {
  const found = [...frames].filter(([, frame]) => hasPoint(frame, point));
  const [smallest] = found.toSorted(([, a], [, b]) => a.width * a.height - b.width * b.height);
  return found.some(([id]) => id === own) ? own : smallest?.[0];
}

function hasPoint(frame: Box, point: Point): boolean {
  return overlaps(frame, { ...point, width: 0, height: 0 });
}

/** The boxes that a frame holds, with those that it holds once it goes around the first ones. */
export function heldBy(frame: Box, boxes: [id: string, box: Box][]): Set<string> {
  let grown = frame;
  for (let count = 0; ; ) {
    const held = boxes.filter(([, box]) => holds(grown, box));
    if (held.length === count) return new Set(held.map(([id]) => id));
    count = held.length;
    grown = union(frame, around(held.map(([, box]) => box))!);
  }
}

/** What can be in a project, with the one that it is in. */
export function membersIn({ elements, shapes = [] }: Diagram): { id: string; project?: string | undefined }[] {
  return [...elements, ...shapes];
}

/** Where the author left a frame, and its size. */
export function savedFrame(diagram: Diagram, id: string): Box | undefined {
  const { position, width = NEW_FRAME.width, height = NEW_FRAME.height } = drawnOf(diagram, id);
  if (!position) return undefined;
  return { ...position, width: Math.max(width, LEAST_FRAME.width), height: Math.max(height, LEAST_FRAME.height) };
}

export type Way = "left" | "right" | "down";

/** The least between two boxes. */
const CLEARANCE = 24;
/** Under all the boxes, with some room. The same as the columns of the systems. */
const ROW_GAP = 56;

/** What has a place already, while the page looks for one for something else. */
export class Room {
  readonly #taken: { box: Box; project: string | undefined }[] = [];
  /** By the id of the project. Each one grows with what is put in it. */
  readonly #frames: Map<string, Box>;

  constructor(frames: Map<string, Box>) {
    this.#frames = new Map(frames);
  }

  get boxes(): Box[] {
    return this.#taken.map(({ box }) => box);
  }

  frameOf(project: string | undefined): Box | undefined {
    return project === undefined ? undefined : this.#frames.get(project);
  }

  add(box: Box, project: string | undefined) {
    this.#taken.push({ box, project });
    const frame = this.frameOf(project);
    if (project !== undefined && frame) this.#frames.set(project, union(frame, around([box])!));
  }

  /**
   * Moves a box one way until it touches nothing, and until it is in no frame but its own. What is not of its
   * project stays clear of the frame around it too. The places are whole numbers: with the decimals of a file
   * written by hand, a sum can fall just short of the last box, and this would never end.
   */
  clear(box: Box, way: Way, project: string | undefined): Box {
    const others = [
      ...this.#taken.map((other) => ({ box: other.box, isOutside: other.project !== project })),
      ...this.#otherFrames(project).map((frame) => ({ box: frame, isOutside: true })),
    ];
    const roomBy = (isOutside: boolean) => (isOutside && project !== undefined ? FRAME_ROOM : { side: 0, top: 0, bottom: 0 });
    let free = box;
    for (;;) {
      const { x, y, width, height } = free;
      const found = others.find(({ box: other, isOutside }) => {
        const { side, top, bottom } = roomBy(isOutside);
        const [left, above] = [x - CLEARANCE - side, y - CLEARANCE - top];
        const right = x + width + CLEARANCE + side;
        const below = y + height + CLEARANCE + bottom;
        return overlaps({ x: left, y: above, width: right - left, height: below - above }, other);
      });
      if (!found) return free;
      const { box: blocker, isOutside } = found;
      const { side, top } = roomBy(isOutside);
      if (way === "down") free = { ...free, y: Math.ceil(blocker.y + blocker.height) + CLEARANCE + top };
      if (way === "right") free = { ...free, x: Math.ceil(blocker.x + blocker.width) + CLEARANCE + side };
      if (way === "left") free = { ...free, x: Math.floor(blocker.x) - CLEARANCE - side - width };
    }
  }

  /** The first of some places where the frame of the project grows over nothing else, or just the first one. */
  best(places: Box[], project: string | undefined): Box {
    const frame = this.frameOf(project);
    if (!frame) return places[0]!;
    const outside = [
      ...this.#taken.filter((other) => other.project !== project).map(({ box }) => box),
      ...this.#otherFrames(project),
    ].filter((box) => !overlaps(frame, box));
    const isFine = (place: Box) => !outside.some((box) => overlaps(union(frame, around([place])!), box));
    return places.find(isFine) ?? places[0]!;
  }

  /** Whether the frame of the project can have the box as it is. */
  fits(box: Box, project: string): boolean {
    const frame = this.frameOf(project);
    if (!frame) return false;
    const { width, height } = union(frame, around([box])!);
    return width === frame.width && height === frame.height;
  }

  /** A free place in the frame of a project, from the top. If there is none, the frame grows for it. */
  inside(project: string, size: Size): Point {
    const frame = this.frameOf(project)!;
    const x = Math.ceil(frame.x) + FRAME_ROOM.side;
    const top = Math.ceil(frame.y) + FRAME_ROOM.top;
    const rows = [top, ...this.boxes.map((box) => Math.ceil(box.y + box.height) + CLEARANCE)];
    for (const y of rows.filter((row) => row >= top).sort((a, b) => a - b)) {
      const place = this.clear({ ...size, x, y }, "right", project);
      if (this.fits(place, project)) return place;
    }
    const start = { ...size, x, y: top };
    return this.best([this.clear(start, "down", project), this.clear(start, "right", project)], project);
  }

  #otherFrames(project: string | undefined): Box[] {
    return [...this.#frames].filter(([id]) => id !== project).map(([, frame]) => frame);
  }
}

/** What is taken by the boxes that have a place, and by the frames that do. */
export function roomFor(diagram: Diagram, boxes: Map<string, Box>): Room {
  const members = membersIn(diagram).flatMap(({ id, project }) => {
    const box = boxes.get(id);
    return box ? [{ box, project }] : [];
  });
  const frames = (diagram.projects ?? []).flatMap(({ id }) => {
    const own = members.filter(({ project }) => project === id).map(({ box }) => box);
    const saved = savedFrame(diagram, id);
    const inside = around(own);
    const frame = saved && inside ? union(saved, inside) : (saved ?? inside);
    return frame ? [[id, frame] as const] : [];
  });
  const room = new Room(new Map(frames));
  for (const { box, project } of members) room.add(box, project);
  return room;
}

/**
 * The frame of each project. It is where the author left it, and always goes around all that is in it.
 * One that has nothing and no place goes below everything.
 */
export function placeFrames(diagram: Diagram, boxes: Map<string, Box>): Map<string, Box> {
  const { projects = [] } = diagram;
  const room = roomFor(diagram, boxes);
  const known = projects.flatMap(({ id }) => room.frameOf(id) ?? []);
  const all = [...boxes.values(), ...known];
  let x = Math.min(...(all.length > 0 ? all.map((box) => box.x) : [0]));
  const y = all.length > 0 ? Math.max(...all.map(({ y, height }) => y + height)) + ROW_GAP : 0;
  return new Map(
    projects.map(({ id }) => {
      const frame = room.frameOf(id);
      if (frame) return [id, frame];
      const own = { ...NEW_FRAME, x, y };
      x += own.width + ROW_GAP;
      return [id, own];
    }),
  );
}
