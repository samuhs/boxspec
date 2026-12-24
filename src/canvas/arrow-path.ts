import type { Box } from "./placement.js";

export interface Point {
  x: number;
  y: number;
}

/** How an arrow goes from one end to the other. */
export type Route =
  /** Straight across the space between two boxes. `bow` moves it up or down, away from others with the same ends. */
  | { kind: "across"; bow: number }
  /** Out of the right side, along a vertical line and back. `turn` is how far the line is from the ends. */
  | { kind: "around"; turn: number };

export interface ArrowPath {
  /** For the "d" of an SVG path. */
  d: string;
  /** From 0, at the start, to 1. */
  pointAt(progress: number): Point;
}

export function arrowPath(source: Point, target: Point, route: Route): ArrowPath {
  return route.kind === "across" ? across(source, target, route.bow) : around(source, target, route.turn);
}

function across(source: Point, target: Point, bow: number): ArrowPath {
  const direction = target.x >= source.x ? 1 : -1;
  const reach = direction * Math.max(30, Math.abs(target.x - source.x) / 2);
  const points = [
    source,
    { x: source.x + reach, y: source.y + bow },
    { x: target.x - reach, y: target.y + bow },
    target,
  ] as const;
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

/** From the middle to both ends, closer than any text could need. */
const TEXT_PLACES = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8];

/** Where on the arrow its text covers nothing in `taken`, or the middle if there is no such place. */
export function textPlace(path: ArrowPath, text: string, taken: Box[]): { progress: number; box: Box } {
  const places = TEXT_PLACES.map((progress) => ({ progress, box: textBox(path.pointAt(progress), text) }));
  return places.find(({ box }) => taken.every((other) => !overlaps(box, other))) ?? places[0]!;
}

/** About the size that the text has on the screen. */
function textBox({ x, y }: Point, text: string): Box {
  const width = text.length * 7 + 12;
  const height = 18;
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

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
