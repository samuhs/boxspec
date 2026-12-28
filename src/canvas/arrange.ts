import { overlaps, union, type Box, type Point, type Size } from "./box.js";

/** Something to find a place for: a box, or a whole project with all that is in it. */
export interface Block extends Size {
  id: string;
}

export interface Link {
  from: string;
  to: string;
}

/** Between two neighbours: room for the arrows and what is written on them. */
export const COLUMN_GAP = 200;
export const ROW_GAP = 56;

/** How much wider than high the drawing should be, as what is free in a window between the two panels. */
const ASPECT = 1.5;
/** What a drawing one pixel bigger costs, next to an arrow one pixel longer: a part for each arrow, and a fixed one. */
const EXTENT = { each: 1, fixed: 3 };
/** An arrow to the same column goes round the boxes, and one to the left goes against the reading. */
const SAME_COLUMN = 260;
const BACKWARDS = 500;
/** Those without arrows are read in the order of the file: how much it counts that one is far from the last one, or before it. */
const READING = { far: 0.3, before: 300 };
/** Of two arrows that cross, on a straight line. */
const CROSSING = 50;
/** The least between a new block and what has a place already. */
const CLEARANCE = 40;
/** How many blocks and arrows to go through, over all the arrangements, so that a very big drawing opens fast too. */
const MOST_STEPS = 3_000_000;
/** How many answers to keep: most edits, such as of a note, change neither a size nor an arrow. */
const MOST_KNOWN = 50;

/** Blocks by their number, from the top, in columns from the left. */
type Columns = number[][];

/** Keeps the last answers of a search over blocks and links. */
export function remembering(search: (blocks: Block[], links: Link[]) => Map<string, Point>): typeof search {
  const known = new Map<string, Map<string, Point>>();
  return (blocks, links) => {
    const asked = JSON.stringify([blocks.map(({ id, width, height }) => [id, width, height]), links.map(({ from, to }) => [from, to])]);
    const before = known.get(asked);
    if (before) return before;
    const found = search(blocks, links);
    if (known.size >= MOST_KNOWN) known.delete(known.keys().next().value!);
    known.set(asked, found);
    return found;
  };
}

/**
 * Puts the blocks in columns, so that the drawing has about the shape of a window, what is linked is close, and most
 * arrows go to the right. The same blocks and links, in the same order, always give the same places.
 */
export const arrange = remembering(search);

function search(blocks: Block[], links: Link[]): Map<string, Point> {
  const numbers = new Map(blocks.map(({ id }, index) => [id, index]));
  const pairs = links.flatMap(({ from, to }) => {
    const [start, end] = [numbers.get(from), numbers.get(to)];
    return start === undefined || end === undefined || start === end ? [] : [[start, end] as const];
  });
  const cost = costOf(blocks, pairs);
  const layers = layersOf(blocks.length, pairs);
  const area = blocks.reduce((sum, { width, height }) => sum + (width + COLUMN_GAP) * (height + ROW_GAP), 0);
  const height = Math.max(Math.sqrt(area / ASPECT), ...blocks.map((block) => block.height));

  let best: Columns = [];
  let least = Infinity;
  const starts = [
    ...[1, 1.5].flatMap((room) => [split(layers, blocks, height * room), fill(layers.flat(), blocks, height * room)]),
    layers,
  ];
  const looks = MOST_STEPS / (blocks.length + pairs.length) / starts.length;
  for (const start of starts) {
    const found = improve(start, cost, looks);
    const total = found.cost + CROSSING * crossingsIn(found.columns, blocks, pairs);
    if (total < least) [best, least] = [found.columns, total];
  }
  const { x, y } = placesIn(best, blocks);
  return new Map(blocks.map(({ id }, index) => [id, { x: Math.round(x[index]!), y: Math.round(y[index]!) }]));
}

/**
 * Puts the blocks beside what has a place already, which stays where it is: near what they are linked to, and where the
 * drawing grows the least. `placed` has what an arrow can link, and `obstacles` all that a block cannot be over.
 */
export function arrangeAround(blocks: Block[], links: Link[], placed: Map<string, Box>, obstacles: Box[]): Map<string, Point> {
  const boxes = new Map(placed);
  const taken = [...obstacles];
  const found = new Map<string, Point>();
  for (const { id, width, height } of blocks) {
    const own = links.filter(({ from, to }) => from !== to && (from === id || to === id));
    const weight = EXTENT.fixed + EXTENT.each * own.length;
    const all = taken.reduce(union);
    const costAt = (box: Box) => {
      const { width: wide, height: high } = union(all, box);
      let sum = weight * Math.max(wide / ASPECT, high) + (wide / ASPECT + high) / 10;
      for (const { from, to } of own) {
        const other = boxes.get(from === id ? to : from);
        if (other) sum += from === id ? costOfArrow(box, other) : costOfArrow(other, box);
      }
      return sum;
    };
    const isFree = ({ x, y }: Point) =>
      !taken.some((box) =>
        overlaps({ x: x - CLEARANCE, y: y - CLEARANCE, width: width + 2 * CLEARANCE, height: height + 2 * CLEARANCE }, box),
      );
    let best: Box | undefined;
    let least = Infinity;
    for (const box of taken) {
      const beside: Point[] = [
        { x: box.x + box.width + COLUMN_GAP, y: box.y },
        { x: box.x, y: box.y + box.height + ROW_GAP },
        { x: box.x - COLUMN_GAP - width, y: box.y },
        { x: box.x, y: box.y - ROW_GAP - height },
      ];
      for (const corner of beside) {
        const place = { x: Math.round(corner.x), y: Math.round(corner.y), width, height };
        const cost = costAt(place);
        if (cost < least && isFree(place)) [best, least] = [place, cost];
      }
    }
    // There is always one: on the right of the last box to the right.
    boxes.set(id, best!);
    taken.push(best!);
    found.set(id, { x: best!.x, y: best!.y });
  }
  return found;
}

/** Whoever starts an arrow comes before whoever it reaches, except where the arrows go round in a circle. */
function layersOf(count: number, pairs: (readonly [number, number])[]): Columns {
  const next = Array.from({ length: count }, () => new Set<number>());
  for (const [from, to] of pairs) next[from]!.add(to);

  // Depth first: a block is finished after all that it reaches, and an arrow back to an open one is a circle.
  const state = new Map<number, "open" | "finished">();
  const finished: number[] = [];
  const forward = new Map<number, number[]>();
  const visit = (block: number) => {
    state.set(block, "open");
    forward.set(block, [...next[block]!].filter((target) => state.get(target) !== "open"));
    for (const target of forward.get(block)!) if (!state.has(target)) visit(target);
    state.set(block, "finished");
    finished.push(block);
  };
  for (let block = 0; block < count; block++) if (!state.has(block)) visit(block);

  const layer = new Array<number>(count).fill(0);
  for (const block of finished.toReversed()) {
    for (const target of forward.get(block)!) layer[target] = Math.max(layer[target]!, layer[block]! + 1);
  }
  const layers: Columns = [];
  for (let block = 0; block < count; block++) (layers[layer[block]!] ??= []).push(block);
  return layers;
}

/** The layers, each one in as many columns as it needs. */
function split(layers: Columns, blocks: Block[], height: number): Columns {
  return layers.flatMap((layer) => fill(layer, blocks, height));
}

function fill(order: number[], blocks: Block[], height: number): Columns {
  const columns: Columns = [];
  let used = Infinity;
  for (const block of order) {
    const own = blocks[block]!.height + ROW_GAP;
    if (used + own > height + ROW_GAP) {
      columns.push([]);
      used = 0;
    }
    columns.at(-1)!.push(block);
    used += own;
  }
  return columns;
}

/** Where each block is, by its number. The columns have their middles at the same height. */
function placesIn(columns: Columns, blocks: Block[]) {
  const [x, y] = [new Array<number>(blocks.length).fill(0), new Array<number>(blocks.length).fill(0)];
  let left = 0;
  let height = 0;
  const heights = columns.map((column) => column.reduce((sum, block) => sum + blocks[block]!.height + ROW_GAP, -ROW_GAP));
  for (const own of heights) height = Math.max(height, own);
  columns.forEach((column, index) => {
    let top = (height - heights[index]!) / 2;
    let width = 0;
    for (const block of column) {
      x[block] = left;
      y[block] = top;
      top += blocks[block]!.height + ROW_GAP;
      width = Math.max(width, blocks[block]!.width);
    }
    left += width + COLUMN_GAP;
  });
  return { x, y, width: left - COLUMN_GAP, height };
}

/** How far from good an arrangement is: how big it is, and how long the arrows are. */
function costOf(blocks: Block[], pairs: (readonly [number, number])[]): (columns: Columns) => number {
  const weight = EXTENT.fixed + EXTENT.each * pairs.length;
  const linked = new Set(pairs.flat());
  const alone = blocks.map((_, index) => index).filter((index) => !linked.has(index));
  return (columns) => {
    const { x, y, width, height } = placesIn(columns, blocks);
    let sum = weight * Math.max(width / ASPECT, height) + (width / ASPECT + height) / 10;
    const boxes = blocks.map(({ width, height }, index) => ({ x: x[index]!, y: y[index]!, width, height }));
    for (const [from, to] of pairs) sum += costOfArrow(boxes[from]!, boxes[to]!);
    for (let index = 1; index < alone.length; index++) {
      const [last, own] = [alone[index - 1]!, alone[index]!];
      sum += READING.far * (Math.abs(x[own]! - x[last]!) + Math.abs(y[own]! - y[last]!));
      if (x[own]! < x[last]! || (x[own] === x[last] && y[own]! < y[last]!)) sum += READING.before;
    }
    return sum;
  };
}

/** About how long it is, and what it costs to read. */
function costOfArrow(from: Box, to: Box): number {
  const down = Math.abs(from.y + from.height / 2 - to.y - to.height / 2);
  if (to.x >= from.x + from.width) return down + to.x - from.x - from.width;
  if (from.x >= to.x + to.width) return down + from.x - to.x - to.width + BACKWARDS;
  return down + SAME_COLUMN;
}

function crossingsIn(columns: Columns, blocks: Block[], pairs: (readonly [number, number])[]): number {
  const { x, y } = placesIn(columns, blocks);
  const middle = (block: number) => ({ x: x[block]! + blocks[block]!.width / 2, y: y[block]! + blocks[block]!.height / 2 });
  const lines = pairs.map(([from, to]) => [middle(from), middle(to)] as const);
  const turn = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  let count = 0;
  lines.forEach(([a, b], index) => {
    for (const [c, d] of lines.slice(index + 1)) {
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) count++;
    }
  });
  return count;
}

/** Moves one block at a time, or with all below it, to where it is best, until no move helps. */
function improve(start: Columns, cost: (columns: Columns) => number, looks: number): { columns: Columns; cost: number } {
  let columns = start;
  let least = cost(columns);
  const order = start.flat();
  for (let isBetter = true; isBetter && looks > 0; ) {
    isBetter = false;
    for (const block of order) {
      const options: Columns[] = [];
      const column = columns.find((all) => all.includes(block))!;
      const below = column.slice(column.indexOf(block));
      for (const moved of below.length > 1 ? [[block], below] : [[block]]) {
        const without = columns.map((all) => all.filter((other) => !moved.includes(other))).filter((all) => all.length > 0);
        for (let index = 0; index <= without.length; index++) {
          options.push(without.toSpliced(index, 0, moved));
          const other = without[index];
          for (let row = 0; other && row <= other.length; row++) options.push(without.with(index, other.toSpliced(row, 0, ...moved)));
        }
      }
      looks -= options.length;
      for (const option of options) {
        const own = cost(option);
        if (own < least - 0.01) {
          [columns, least] = [option, own];
          isBetter = true;
        }
      }
      if (looks <= 0) break;
    }
  }
  return { columns, cost: least };
}
