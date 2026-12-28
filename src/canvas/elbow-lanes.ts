import { overlaps, type Box, type Point } from "./box.js";
import { edgeOf, isSideways, type Around, type Track } from "./elbow-search.js";

/** Between two lines that run side by side, where there is room. */
const LANE = 12;
/** From a line to a box, where there is room. */
const MARGIN = 12;
/** A passage up to this wide has its lines in the middle. In a wider one, they stay beside the box that they go around. */
const PASSAGE = 260;
/** Two lines one after the other, and closer than this, would look like one. */
const AFTER = 10;
/** Closer than this, two lines cannot be told apart. */
const TIGHT = 5;
/** Two lines can still be together for this long, such as beside a box where both end. */
const SHORT = 40;

export interface Spread {
  /** Of each track, from end to end. */
  points: Point[][];
  /** The tracks that do not fit where they are, in groups that are in the way of each other. */
  crowds: Set<Track>[];
}

/**
 * Gives each line a place of its own where several go through the same passage or end on the same side of a box, in
 * the order in which they cross the least. No line goes over a box to make room.
 */
export function spread(tracks: Track[], around: Around): Spread {
  const lines = tracks.map((track) => straightened(lineOf(track), around));
  // Each pass moves the lines that go along one axis, from where the pass before left the others.
  spreadAlong(lines, true, around);
  const tight = [...spreadAlong(lines, false, around), ...spreadAlong(lines, true, around)];
  return { points: lines.map(pointsOf), crowds: groupsOf(tight) };
}

function groupsOf(pairs: [Track, Track][]): Set<Track>[] {
  let groups: Set<Track>[] = [];
  for (const pair of pairs) {
    const [joined, others] = [groups.filter((group) => pair.some((track) => group.has(track))), groups.filter((group) => !pair.some((track) => group.has(track)))];
    groups = [...others, new Set([...joined.flatMap((group) => [...group]), ...pair])];
  }
  return groups;
}

/** A track as its stretches: only where each one is across its own direction, since the others say how long it is. */
interface Line {
  track: Track;
  /** Whether the first stretch goes along y. The others take turns. */
  startsDown: boolean;
  places: number[];
  /** Where it starts and ends, along the first and the last stretch. */
  start: number;
  end: number;
}

function lineOf(track: Track): Line {
  const { from, to, points } = track;
  const startsDown = !isSideways(from);
  const places = points.slice(1).map(({ x, y }, index) => ((index % 2 === 0) === startsDown ? x : y));
  return { track, startsDown, places, start: edgeOf(from), end: edgeOf(to) };
}

/** Without the small steps between two stretches that can meet halfway, such as from one end to another that faces it. */
function straightened(line: Line, around: Around): Line {
  const { places, startsDown } = line;
  for (let step = 1; step < places.length - 1; step++) {
    const isDown = (step % 2 === 1) === startsDown;
    const [one, other] = [stretchOf(line, step - 1, isDown, around), stretchOf(line, step + 1, isDown, around)];
    const [min, max] = [Math.max(one.min, other.min), Math.min(one.max, other.max)];
    if (min > max) continue;
    const middle = one.isFirm === other.isFirm ? (one.place + other.place) / 2 : one.isFirm ? one.place : other.place;
    const at = Math.min(max, Math.max(min, middle));
    const [low, high] = [Math.min(one.low, other.low), Math.max(one.high, other.high)];
    const way = isDown ? { x: at, y: low, width: 0.1, height: high - low } : { x: low, y: at, width: high - low, height: 0.1 };
    if (around.boxes.some((box) => overlaps(box, way))) continue;
    return straightened({ ...line, places: [...places.slice(0, step - 1), at, ...places.slice(step + 2)] }, around);
  }
  return line;
}

function pointsOf({ track: { from, to }, startsDown, places }: Line): Point[] {
  const corners = places.slice(1).map((place, index) => {
    const before = places[index]!;
    return (index % 2 === 0) === startsDown ? { x: before, y: place } : { x: place, y: before };
  });
  return [from.touch(places[0]!), ...corners, to.touch(places.at(-1)!)];
}

/** One stretch of a line, among all those that go the same way. */
interface Stretch {
  line: Line;
  index: number;
  /** Where it is now, and how far it can go to each side. */
  place: number;
  wanted: number;
  /** Whether it ends in the point of a shape, where it looks better than beside it. */
  isFirm: boolean;
  min: number;
  max: number;
  /** How much of the other axis it takes. */
  low: number;
  high: number;
}

/** Gives the pairs of lines that are still too close to each other. */
function spreadAlong(lines: Line[], isDown: boolean, around: Around): [Track, Track][] {
  const stretches = lines.flatMap((line) =>
    line.places.flatMap((_, index) => ((index % 2 === 0) === (line.startsDown === isDown) ? [stretchOf(line, index, isDown, around)] : [])),
  );
  const order = inOrder(stretches);
  settle(order);
  for (const { line, index, place } of order.stretches) line.places[index] = place;
  return order.pairs.flatMap(([low, high]): [Track, Track][] => {
    const [one, other] = [order.stretches[low]!, order.stretches[high]!];
    const length = Math.min(one.high, other.high) - Math.max(one.low, other.low);
    const isTight = one.line !== other.line && Math.abs(one.place - other.place) < TIGHT && length > SHORT;
    return isTight ? [[one.line.track, other.line.track]] : [];
  });
}

function stretchOf(line: Line, index: number, isDown: boolean, { boxes, frames }: Around): Stretch {
  const { track, places, start, end } = line;
  const place = places[index]!;
  const ends = [index === 0 ? start : places[index - 1]!, index === places.length - 1 ? end : places[index + 1]!];
  const [low, high] = [Math.min(...ends), Math.max(...ends)];
  let [min, max] = [-Infinity, Infinity];
  const limit = (box: Box, isFrame: boolean) => {
    const [from, to, near, far] = isDown
      ? [box.y, box.y + box.height, box.x, box.x + box.width]
      : [box.x, box.x + box.width, box.y, box.y + box.height];
    if (to <= low || from >= high) return;
    if (far <= place) min = Math.max(min, far);
    else if (near >= place) max = Math.min(max, near);
    else if (!isFrame) isOver = true;
  };
  let isOver = false;
  for (const box of boxes) limit(box, false);
  for (const part of frames) limit(part, true);
  if (isOver) min = max = place; // It had no other way.
  const room = max - min;
  const margin = Math.min(MARGIN, room / 4);
  const middle = (min + max) / 2;
  const free = { min: min + margin, max: max - margin, wanted: room <= PASSAGE ? middle : place };
  const side = index === 0 ? track.from : index === places.length - 1 ? track.to : undefined;
  if (side) {
    // On the side of a box, it stays where that box has a place for it.
    const other = places.length === 1 ? track.to : side;
    const bounds = [Math.max(side.min, other.min), Math.min(side.max, other.max)] as const;
    const own = places.length === 1 ? place : side.at;
    free.min = Math.min(bounds[1], Math.max(bounds[0], free.min));
    free.max = Math.max(free.min, Math.min(bounds[1], free.max));
    free.wanted = own;
  }
  return { line, index, place, low, high, ...free, isFirm: side?.isPointed ?? false, wanted: Math.min(free.max, Math.max(free.min, free.wanted)) };
}

/** Which of two stretches has to come first, by their places in the list. */
interface Order {
  /** From the lowest place to the highest one. */
  stretches: Stretch[];
  /** The pairs that cannot be in the same place, as [before, after]. */
  pairs: [number, number][];
}

function inOrder(stretches: Stretch[]): Order {
  const after: number[][] = stretches.map(() => []);
  const waitsFor = stretches.map(() => 0);
  const pairs: [number, number][] = [];
  for (const [index, one] of stretches.entries()) {
    for (let next = index + 1; next < stretches.length; next++) {
      const other = stretches[next]!;
      const isBeside = one.low < other.high + AFTER && other.low < one.high + AFTER;
      const canMeet = one.min < other.max + LANE && other.min < one.max + LANE;
      if (!isBeside || !canMeet) continue;
      const isFirst = (preference(one, other) || one.wanted - other.wanted || one.place - other.place || index - next) < 0;
      const pair: [number, number] = isFirst ? [index, next] : [next, index];
      pairs.push(pair);
      after[pair[0]]!.push(pair[1]);
      waitsFor[pair[1]]!++;
    }
  }
  const left = new Set(stretches.keys());
  const rank = stretches.map(() => 0);
  const sorted: Stretch[] = [];
  while (left.size > 0) {
    // Three lines can each ask to be before the next one. The one that waits for the fewest goes first then.
    let first = -1;
    for (const index of left) {
      if (first < 0 || waitsFor[index]! < waitsFor[first]! || (waitsFor[index] === waitsFor[first] && stretches[index]!.wanted < stretches[first]!.wanted)) {
        first = index;
      }
    }
    left.delete(first);
    rank[first] = sorted.push(stretches[first]!) - 1;
    for (const next of after[first]!) waitsFor[next]!--;
  }
  const ranked = pairs.map(([one, other]): [number, number] => {
    const [a, b] = [rank[one]!, rank[other]!];
    return a < b ? [a, b] : [b, a];
  });
  return { stretches: sorted, pairs: ranked };
}

/** Below zero if the first one has to be at the lower place, because of the boxes or for the two lines to not cross. */
function preference(one: Stretch, other: Stretch): number {
  const [canBeFirst, canBeLast] = [other.max - one.min >= LANE, one.max - other.min >= LANE];
  if (canBeFirst !== canBeLast) return canBeFirst ? -1 : 1;
  if (one.min > other.max || other.min > one.max) return one.min - other.min;
  if (one.line === other.line) return one.place - other.place;
  return sideAt(one, other, 1) + sideAt(one, other, -1);
}

/** Follows both lines to the higher or the lower end of the two stretches, up to where they part. */
function sideAt(one: Stretch, other: Stretch, way: 1 | -1): number {
  let [first, second] = [walkerOf(one, way), walkerOf(other, way)];
  let sign: 1 | -1 = 1;
  for (;;) {
    const [a, b] = [turnOf(first), turnOf(second)];
    const ahead = (a.at - b.at) * first.way;
    if (Math.abs(ahead) > 0.5) return sign * (ahead < 0 ? a.turn : -b.turn);
    if (a.turn !== b.turn) return sign * Math.sign(a.turn - b.turn);
    if (a.turn === 0 || b.turn === 0) return 0;
    // Both turn to the same side, so the one that is outside before the corner is outside after it.
    if (a.turn === first.way) sign = sign === 1 ? -1 : 1;
    first = { ...first, index: first.index + first.step, way: a.turn };
    second = { ...second, index: second.index + second.step, way: b.turn };
  }
}

/** Somewhere on a line: in one of its stretches, going to a higher or a lower place, and to which stretch comes next. */
interface Walker {
  line: Line;
  index: number;
  way: 1 | -1;
  step: 1 | -1;
}

function walkerOf({ line, index }: Stretch, way: 1 | -1): Walker {
  const start = index === 0 ? line.start : line.places[index - 1]!;
  const end = index === line.places.length - 1 ? line.end : line.places[index + 1]!;
  return { line, index, way, step: end >= start === way > 0 ? 1 : -1 };
}

/** Where a stretch ends, and whether the line goes on to a higher place, to a lower one or not at all. */
function turnOf({ line, index, step }: Walker): { at: number; turn: 1 | -1 | 0 } {
  const { places, start, end } = line;
  const next = index + step;
  if (next < 0) return { at: start, turn: 0 };
  if (next >= places.length) return { at: end, turn: 0 };
  const beyond = next + step;
  const goal = beyond < 0 ? start : beyond >= places.length ? end : places[beyond]!;
  return { at: places[next]!, turn: goal >= places[index]! ? 1 : -1 };
}

/**
 * Without the pairs that the limits do not let be in this order: the first is after a third one that can only be at a
 * higher place than the second. Then that same limit keeps them apart, the other way round.
 */
function possible(stretches: Stretch[], pairs: [number, number][]): [number, number][] {
  const lowest = stretches.map(({ min }) => min);
  return pairs
    .toSorted(([one], [other]) => one - other)
    .filter(([low, high]) => {
      if (lowest[low]! > stretches[high]!.max) return false;
      lowest[high] = Math.max(lowest[high]!, lowest[low]!);
      return true;
    });
}

/** Puts each stretch as close as it can to where it wants to be, apart from the others and inside its own limits. */
function settle({ stretches, pairs: wanted }: Order): void {
  const pairs = possible(stretches, wanted);
  const before = new Map<number, { index: number; other: number }[]>();
  const after = new Map<number, { index: number; other: number }[]>();
  const add = (to: typeof before, key: number, value: { index: number; other: number }) => {
    const known = to.get(key);
    if (known) known.push(value);
    else to.set(key, [value]);
  };
  pairs.forEach(([low, high], index) => {
    add(before, high, { index, other: low });
    add(after, low, { index, other: high });
  });
  const gaps = pairs.map(() => LANE);
  const count = stretches.length;
  const [lowest, highest] = [new Float64Array(count), new Float64Array(count)];
  // Where not all of them fit, those that are in the way of each other get closer, and no others.
  for (let tries = 0; tries < 40; tries++) {
    for (let index = 0; index < count; index++) {
      let least = stretches[index]!.min;
      for (const { index: pair, other } of before.get(index) ?? []) least = Math.max(least, lowest[other]! + gaps[pair]!);
      lowest[index] = least;
    }
    for (let index = count - 1; index >= 0; index--) {
      let most = stretches[index]!.max;
      for (const { index: pair, other } of after.get(index) ?? []) most = Math.min(most, highest[other]! - gaps[pair]!);
      highest[index] = most;
    }
    let isTight = false;
    pairs.forEach(([low, high], pair) => {
      if (lowest[low]! + gaps[pair]! <= highest[high]! + 0.01) return;
      gaps[pair]! *= 0.85;
      isTight = true;
    });
    if (!isTight) break;
  }
  // Pushed only up, and only down. Halfway, a group of lines is around where its lines want to be.
  const [up, down] = [new Float64Array(count), new Float64Array(count)];
  for (let index = 0; index < count; index++) {
    let least = lowest[index]!;
    for (const { index: pair, other } of before.get(index) ?? []) least = Math.max(least, up[other]! + gaps[pair]!);
    up[index] = Math.max(least, Math.min(highest[index]!, stretches[index]!.wanted));
  }
  for (let index = count - 1; index >= 0; index--) {
    let most = highest[index]!;
    for (const { index: pair, other } of after.get(index) ?? []) most = Math.min(most, down[other]! - gaps[pair]!);
    down[index] = Math.min(most, Math.max(lowest[index]!, stretches[index]!.wanted));
  }
  stretches.forEach((stretch, index) => {
    const place = (up[index]! + down[index]!) / 2;
    stretch.place = Math.min(stretch.max, Math.max(stretch.min, Math.round(place * 10) / 10));
  });
}
