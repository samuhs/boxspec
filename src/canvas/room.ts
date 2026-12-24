import { overlaps, type Point } from "./arrow-path.js";
import { around, FRAME_ROOM, union } from "./frame-box.js";
import type { Box } from "./placement.js";

export type Way = "left" | "right" | "down";

/** The least between two boxes. */
const CLEARANCE = 24;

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
  inside(project: string, size: { width: number; height: number }): Point {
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
