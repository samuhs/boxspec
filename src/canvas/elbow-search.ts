import type { Box, Point } from "./box.js";
import type { LineEnd } from "./line-ends.js";

/** The way of one line in horizontal and vertical stretches, before it makes room for the others. */
export interface Track {
  from: LineEnd;
  to: LineEnd;
  /** Where it starts, each corner, and where it ends. */
  points: Point[];
}

/** What the lines go around. */
export interface Around {
  boxes: Box[];
  /** The names and the borders of the frames. A line can go over one, but not along it. */
  frames: Box[];
}

/** How far from a box a line goes past it, where there is room. */
const APART = 20;
/** Closer than this, a line touches the box. */
const TOUCH = 2;
/** How much longer a line may be to save a bend. */
const COST_OF_BEND = 40;
/** For each pixel over a box. A line can still do it, because one that has no other way must be drawn. */
const COST_OF_HIDDEN = 40;
/** For each pixel over the name or the border of a frame. */
const COST_OF_FRAME = 3;
/** For each pixel beside others in a place where not all of them fit. */
const COST_OF_CROWD = 1.5;

/**
 * Finds the shortest ways with few bends around the boxes. A line can only run where it passes a box at some
 * distance, or where it leaves one, which are few places: a grid of lines, and not all the points of the drawing.
 * Each way is found alone, so that a new arrow changes no other one.
 */
export class ElbowSearch {
  readonly #boxes: Box[];
  readonly #xs: number[];
  readonly #ys: number[];
  /** What it costs to go over the boxes from each crossing of the grid to the next one, to the right and down. */
  readonly #overRight: Float64Array;
  readonly #overDown: Float64Array;
  /** For each crossing, reached along x and along y: the cost up to there, and where it came from. */
  readonly #cost: Float64Array;
  readonly #before: Int32Array;
  readonly #round: Uint32Array;
  #current = 0;
  readonly #waiting = new Queue();

  constructor({ boxes, frames }: Around, ends: LineEnd[]) {
    this.#boxes = boxes;
    const [xs, ys] = [new Set<number>(), new Set<number>()];
    for (const box of boxes) {
      xs.add(box.x - this.#room(box, "left")).add(box.x + box.width + this.#room(box, "right"));
      ys.add(box.y - this.#room(box, "top")).add(box.y + box.height + this.#room(box, "bottom"));
    }
    for (const { x, y, width, height } of frames) {
      xs.add(x - APART / 2).add(x + width + APART / 2);
      ys.add(y - APART / 2).add(y + height + APART / 2);
    }
    for (const end of ends) (isSideways(end) ? ys : xs).add(end.at);
    this.#xs = [...xs].sort((a, b) => a - b);
    this.#ys = [...ys].sort((a, b) => a - b);
    const size = this.#xs.length * this.#ys.length;
    this.#overRight = new Float64Array(size);
    this.#overDown = new Float64Array(size);
    this.#cost = new Float64Array(size * 2);
    this.#before = new Int32Array(size * 2);
    this.#round = new Uint32Array(size * 2);
    for (const box of boxes) this.#cover(box, COST_OF_HIDDEN);
    for (const part of frames) this.#cover(part, COST_OF_FRAME);
  }

  /** The best way between any of the first ends and any of the others, but not back to the same side of a box. */
  find(from: LineEnd[], to: LineEnd[]): Track {
    const isLoop = from[0]!.box === to[0]!.box;
    if (!isLoop) return this.#best(from, to)!.track;
    const found = from.flatMap((start) => this.#best([start], to.filter(({ side }) => side !== start.side)) ?? []);
    return found.reduce((best, other) => (other.cost < best.cost ? other : best)).track;
  }

  /** Asks the lines that look for a way after this to not go along this one. */
  crowd({ points }: Track): void {
    const near = APART / 2 - TOUCH;
    points.slice(1).forEach(({ x, y }, index) => {
      const before = points[index]!;
      const [left, top] = [Math.min(x, before.x), Math.min(y, before.y)];
      const [width, height] = [Math.abs(x - before.x), Math.abs(y - before.y)];
      // Only along it. Crossing it is fine.
      const [over, box] = width > height
        ? [this.#overRight, { x: left, y: top - near, width, height: 2 * near }] as const
        : [this.#overDown, { x: left - near, y: top, width: 2 * near, height }] as const;
      this.#add(over, box, COST_OF_CROWD);
    });
  }

  /** From a side of a box to the closest line of the grid that goes along it: half of the way to the next box, if that is close. */
  #room(box: Box, side: LineEnd["side"]): number {
    let room = 2 * APART;
    for (const other of this.#boxes) {
      const isFacing =
        side === "left" || side === "right"
          ? other.y < box.y + box.height && box.y < other.y + other.height
          : other.x < box.x + box.width && box.x < other.x + other.width;
      if (other === box || !isFacing) continue;
      const gap = {
        left: box.x - other.x - other.width,
        right: other.x - box.x - box.width,
        top: box.y - other.y - other.height,
        bottom: other.y - box.y - box.height,
      }[side];
      if (gap >= 0) room = Math.min(room, gap);
    }
    return Math.max(TOUCH, room / 2);
  }

  #cover(box: Box, cost: number): void {
    this.#add(this.#overRight, box, cost);
    this.#add(this.#overDown, box, cost);
  }

  /** Makes it cost more to go along x, or along y, over a box. */
  #add(over: Float64Array, { x, y, width, height }: Box, cost: number): void {
    const isDown = over === this.#overDown;
    const columns = this.#xs.length;
    const [along, across] = isDown ? [this.#ys, this.#xs] : [this.#xs, this.#ys];
    const [start, end] = isDown ? [y - TOUCH, y + height + TOUCH] : [x - TOUCH, x + width + TOUCH];
    const [near, far] = isDown ? [x - TOUCH, x + width + TOUCH] : [y - TOUCH, y + height + TOUCH];
    for (let line = firstFrom(across, near); line < across.length && across[line]! < far; line++) {
      for (let at = Math.max(0, firstFrom(along, start) - 1); at < along.length - 1 && along[at]! < end; at++) {
        const length = Math.min(along[at + 1]!, end) - Math.max(along[at]!, start);
        if (length > 0) over[isDown ? at * columns + line : line * columns + at]! += length * cost;
      }
    }
  }

  /** Where a line is out of its own box, and going along x (0) or y (1). */
  #outOf(end: LineEnd): number {
    const room = this.#room(end.box, end.side);
    const edge = edgeOf(end);
    const out = end.side === "left" || end.side === "top" ? edge - room : edge + room;
    const [x, y] = isSideways(end) ? [out, end.at] : [end.at, out];
    return (firstFrom(this.#ys, y) * this.#xs.length + firstFrom(this.#xs, x)) * 2 + (isSideways(end) ? 0 : 1);
  }

  #best(from: LineEnd[], to: LineEnd[]): { track: Track; cost: number } | undefined {
    const [xs, ys, waiting] = [this.#xs, this.#ys, this.#waiting];
    const columns = xs.length;
    const starts = new Map(from.map((end) => [this.#outOf(end), end]));
    const goals = to.map((end) => {
      const state = this.#outOf(end);
      const crossing = state >> 1;
      return { state, end, x: xs[crossing % columns]!, y: ys[Math.floor(crossing / columns)]! };
    });
    const round = ++this.#current;
    /** What is still to go, at the least. */
    const left = (column: number, row: number) => {
      let least = Infinity;
      for (const { end, x, y } of goals) least = Math.min(least, Math.abs(xs[column]! - x) + Math.abs(ys[row]! - y) + end.cost);
      return least;
    };
    const reach = (state: number, cost: number, before: number) => {
      if (this.#round[state] === round && this.#cost[state]! <= cost) return;
      this.#round[state] = round;
      this.#cost[state] = cost;
      this.#before[state] = before;
      const crossing = state >> 1;
      waiting.push(cost + left(crossing % columns, Math.floor(crossing / columns)), state);
    };
    waiting.clear();
    for (const [state, end] of starts) reach(state, end.cost, -1);

    let best: { goal: (typeof goals)[number]; cost: number } | undefined;
    for (;;) {
      const next = waiting.pop();
      if (!next || (best && next.cost >= best.cost)) break;
      const { state } = next;
      const crossing = state >> 1;
      const [column, row, isDown] = [crossing % columns, Math.floor(crossing / columns), (state & 1) === 1];
      const cost = this.#cost[state]!;
      if (next.cost > cost + left(column, row) + 1e-6) continue; // It was reached in a better way since.
      for (const goal of goals) {
        if (goal.state === state && (!best || cost + goal.end.cost < best.cost)) best = { goal, cost: cost + goal.end.cost };
      }
      reach(state ^ 1, cost + COST_OF_BEND, state);
      if (isDown) {
        if (row > 0) reach(state - 2 * columns, cost + ys[row]! - ys[row - 1]! + this.#overDown[crossing - columns]!, state);
        if (row < ys.length - 1) reach(state + 2 * columns, cost + ys[row + 1]! - ys[row]! + this.#overDown[crossing]!, state);
      } else {
        if (column > 0) reach(state - 2, cost + xs[column]! - xs[column - 1]! + this.#overRight[crossing - 1]!, state);
        if (column < columns - 1) reach(state + 2, cost + xs[column + 1]! - xs[column]! + this.#overRight[crossing]!, state);
      }
    }
    if (!best) return undefined;

    const points: Point[] = [];
    let first = best.goal.state;
    for (let state = best.goal.state; state >= 0; state = this.#before[state]!) {
      const crossing = state >> 1;
      points.unshift({ x: xs[crossing % columns]!, y: ys[Math.floor(crossing / columns)]! });
      first = state;
    }
    const start = starts.get(first)!;
    const { end } = best.goal;
    return { cost: best.cost, track: { from: start, to: end, points: cornersOf([startOf(start), ...points, startOf(end)]) } };
  }
}

export const isSideways = ({ side }: LineEnd) => side === "left" || side === "right";

/** The coordinate of the side of the box. */
export function edgeOf({ box, side }: LineEnd): number {
  return { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height }[side];
}

function startOf(end: LineEnd): Point {
  return isSideways(end) ? { x: edgeOf(end), y: end.at } : { x: end.at, y: edgeOf(end) };
}

/** Without the points where a line does not turn. */
function cornersOf(points: Point[]): Point[] {
  const corners: Point[] = [];
  for (const point of points) {
    const [before, last] = [corners.at(-2), corners.at(-1)];
    if (last && last.x === point.x && last.y === point.y) continue;
    if (before && last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) corners.pop();
    corners.push(point);
  }
  return corners;
}

/** Where the first number that is not below `value` is. */
function firstFrom(sorted: number[], value: number): number {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Gives the cheapest first and, of two that cost the same, the one that came first. */
class Queue {
  #heap: { cost: number; order: number; state: number }[] = [];
  #count = 0;

  clear(): void {
    this.#heap = [];
    this.#count = 0;
  }

  push(cost: number, state: number): void {
    const heap = this.#heap;
    const added = { cost, order: this.#count++, state };
    let at = heap.push(added) - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!isBefore(added, heap[parent]!)) break;
      heap[at] = heap[parent]!;
      at = parent;
    }
    heap[at] = added;
  }

  pop(): { cost: number; state: number } | undefined {
    const heap = this.#heap;
    const [first, last] = [heap[0], heap.pop()];
    if (heap.length === 0 || !last) return first;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && isBefore(heap[child + 1]!, heap[child]!)) child++;
      if (!isBefore(heap[child]!, last)) break;
      heap[at] = heap[child]!;
      at = child;
    }
    heap[at] = last;
    return first;
  }
}

function isBefore(one: { cost: number; order: number }, other: { cost: number; order: number }): boolean {
  return one.cost < other.cost || (one.cost === other.cost && one.order < other.order);
}
