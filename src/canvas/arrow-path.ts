import { overlaps, type Box, type Point } from "./box.js";

/** How an arrow goes from one end to the other. */
export type Route =
  /** Straight across the space between two boxes. `bow` moves it up or down, away from others with the same ends. */
  | { kind: "across"; bow: number }
  /** Out of the right side, along a vertical line and back. `turn` is how far the line is from the ends. */
  | { kind: "around"; turn: number }
  /** In straight stretches between these points, which start and end where the arrow does. */
  | { kind: "line"; points: Point[] };

export interface ArrowPath {
  /** For the "d" of an SVG path. */
  d: string;
  /** From 0, at the start, to 1. */
  pointAt(progress: number): Point;
  /** Its ends and its corners, if it has straight stretches. */
  points?: Point[];
}

export function arrowPath(source: Point, target: Point, route: Route): ArrowPath {
  switch (route.kind) {
    case "across":
      return across(source, target, route.bow);
    case "around":
      return around(source, target, route.turn);
    case "line":
      return linePath(route.points);
  }
}

function across(source: Point, target: Point, bow: number): ArrowPath {
  const direction = target.x >= source.x ? 1 : -1;
  const reach = direction * Math.max(30, Math.abs(target.x - source.x) / 2);
  return bezier([
    source,
    { x: source.x + reach, y: source.y + bow },
    { x: target.x - reach, y: target.y + bow },
    target,
  ]);
}

/** A curve from the first point to the last one, which the other two pull. */
export function bezier(points: readonly [Point, Point, Point, Point]): ArrowPath {
  const [start, first, second, end] = points.map(({ x, y }) => `${x},${y}`);
  return {
    d: `M${start} C${first} ${second} ${end}`,
    pointAt: (progress) => {
      const rest = 1 - progress;
      const weights = [rest ** 3, 3 * rest ** 2 * progress, 3 * rest * progress ** 2, progress ** 3];
      const sum = (axis: "x" | "y") => points.reduce((total, point, index) => total + point[axis] * weights[index]!, 0);
      return { x: sum("x"), y: sum("y") };
    },
  };
}

function around(source: Point, target: Point, turn: number): ArrowPath {
  const x = Math.max(source.x, target.x) + turn;
  const down = target.y >= source.y ? 1 : -1;
  const corner = Math.min(6, Math.abs(target.y - source.y) / 2);
  return {
    d: [
      `M${source.x},${source.y}`,
      `H${x - corner}`,
      `Q${x},${source.y} ${x},${source.y + down * corner}`,
      `V${target.y - down * corner}`,
      `Q${x},${target.y} ${x - corner},${target.y}`,
      `H${target.x}`,
    ].join(" "),
    pointAt: (progress) => ({ x, y: source.y + (target.y - source.y) * progress }),
  };
}

/** How round a corner is, where there is room. */
const ROUND = 8;

/** Through all the points, with round corners. */
export function linePath(points: Point[]): ArrowPath {
  const [first, last] = [points[0]!, points.at(-1)!];
  const corners = points.slice(1, -1).map((corner, index) => {
    const [before, after] = [points[index]!, points[index + 2]!];
    const reach = Math.min(ROUND, distance(before, corner) / 2, distance(corner, after) / 2);
    const [start, end] = [towards(corner, before, reach), towards(corner, after, reach)];
    return `L${start.x},${start.y} Q${corner.x},${corner.y} ${end.x},${end.y}`;
  });
  const lengths = points.slice(1).map((point, index) => distance(points[index]!, point));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return {
    points,
    d: [`M${first.x},${first.y}`, ...corners, `L${last.x},${last.y}`].join(" "),
    pointAt: (progress) => {
      let left = total * progress;
      for (const [index, length] of lengths.entries()) {
        if (left <= length) return towards(points[index]!, points[index + 1]!, left);
        left -= length;
      }
      return last;
    },
  };
}

function distance(one: Point, other: Point): number {
  return Math.hypot(one.x - other.x, one.y - other.y);
}

/** So far from a point on the way to another one. */
export function towards(from: Point, to: Point, length: number): Point {
  const share = length / (distance(from, to) || 1);
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

/** From the middle to both ends, closer than any text could need. */
const TEXT_PLACES = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8];

/**
 * Where on the arrow its text covers nothing in `taken`, or the middle if there is no such place. Of several, the one
 * that covers the least of `lines`, which cannot always be left free.
 */
export function textPlace(path: ArrowPath, text: string, taken: Box[], scale = 1, lines: Box[] = []): { progress: number; box: Box } {
  const places = TEXT_PLACES.map((progress) => ({ progress, box: textBox(path.pointAt(progress), text, scale) }));
  const free = places.filter(({ box }) => taken.every((other) => !overlaps(box, other)));
  if (free.length === 0 || lines.length === 0) return free[0] ?? places[0]!;
  const covered = ({ box }: { box: Box }) => lines.filter((line) => overlaps(box, line)).length;
  return free.map((place) => ({ place, covered: covered(place) })).reduce((best, other) => (other.covered < best.covered ? other : best)).place;
}

/** About the size that the text has in the drawing, larger when the label is kept readable while zoomed out. */
function textBox({ x, y }: Point, text: string, scale: number): Box {
  const width = (text.length * 7 + 12) * scale;
  const height = 18 * scale;
  return { x: x - width / 2, y: y - height / 2, width, height };
}

const DETOURS = [0, -70, 70, -140, 140, -220, 220, -320, 320];
const SAMPLES = Array.from({ length: 24 }, (_, index) => (index + 1) / 25);

/** The bow, as close as possible to the one wanted, that passes over the least of the boxes in the way. */
export function clearBow(source: Point, target: Point, wanted: number, obstacles: Box[]): number {
  const hidden = (bow: number) => {
    const path = across(source, target, bow);
    return SAMPLES.filter((progress) => {
      const point = { ...path.pointAt(progress), width: 1, height: 1 };
      return obstacles.some((box) => overlaps(point, box));
    }).length;
  };
  const bows = DETOURS.map((detour) => ({ bow: wanted + detour, hidden: hidden(wanted + detour) }));
  return bows.reduce((best, other) => (other.hidden < best.hidden ? other : best)).bow;
}
