import type { Diagram, GenericShape } from "../core/index.js";
import { remembering, type Block, type Link } from "./arrange.js";
import { overlaps, type Box, type Point, type Size } from "./box.js";

/** Steps of one project that flows link to each other, which find a place together. */
export interface StepBlock extends Block {
  /** The one of its first step in the file. */
  id: string;
  project: string | undefined;
  /** Of the step where one starts to read, which goes at the height of what the block follows. */
  firstHeight: number;
  /** Of each step, from the corner of the block. */
  steps: Map<string, Point & Size>;
}

export function stepBlocksOf(shapes: GenericShape[], flows: Diagram["flows"], sizeOf: (shape: GenericShape) => Size): StepBlock[] {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const own = (flows ?? []).filter(({ from, to }) => byId.has(from) && byId.has(to) && byId.get(from)!.project === byId.get(to)!.project);
  const near = new Map(shapes.map(({ id }) => [id, [] as string[]]));
  for (const { from, to } of own) {
    near.get(from)!.push(to);
    near.get(to)!.push(from);
  }
  const seen = new Set<string>();
  return shapes.flatMap(({ id, project }) => {
    if (seen.has(id)) return [];
    const found = new Set([id]);
    for (const step of found) for (const other of near.get(step)!) found.add(other);
    for (const step of found) seen.add(step);
    const blocks = shapes.filter((shape) => found.has(shape.id)).map((shape) => {
      const { width, height } = sizeOf(shape);
      return { id: shape.id, width, height };
    });
    const corners = arrangeSteps(blocks, own.filter(({ from }) => found.has(from)));
    const steps = new Map(blocks.map(({ id: step, width, height }) => [step, { ...corners.get(step)!, width, height }]));
    const all = [...steps.values()];
    const first = all.toSorted((one, other) => one.y - other.y || one.x - other.x)[0]!;
    return {
      id,
      project,
      width: Math.max(...all.map(({ x, width }) => x + width)),
      height: Math.max(...all.map(({ y, height }) => y + height)),
      firstHeight: first.height,
      steps,
    };
  });
}

/** Between two steps: room for the arrow and what is written on it. */
const GAP = { column: 90, row: 52 };
/** How much wider than high a logic may be, and the height up to which being higher costs nothing. */
const ASPECT = 1.2;
const SHORT = 900;
/** What a logic one pixel bigger costs, next to an arrow one pixel longer. */
const EXTENT = 3;
/** What is between two steps that follow each other, a branch to the left, a first branch that is not below, and two arrows that cross. */
const COST = { between: 400, left: 120, aside: 150, crossing: 300 };
/** How many times to compare an arrow with a step or another arrow, so that a very big logic opens fast too. */
const MOST_COMPARED = 30_000_000;

type Pair = readonly [from: number, to: number];

/**
 * A logic is read from the top: a step is never above one that comes before it, except to go back to an earlier one.
 * What follows is right below, and the branches open beside where they start. Which column each step is in is what
 * the search chooses. The same steps, in the same order, always give the same places.
 */
const arrangeSteps = remembering((blocks: Block[], flows: Link[]): Map<string, Point> => {
  const numbers = new Map(blocks.map(({ id }, index) => [id, index]));
  const pairs = flows.map(({ from, to }): Pair => [numbers.get(from)!, numbers.get(to)!]).filter(([from, to]) => from !== to);
  const { order, forward } = readingOrder(blocks.length, pairs);
  const mains = forward.filter(([from], index) => forward.findIndex(([other]) => other === from) === index);
  const cost = (columns: number[]) =>
    costOf(placesIn(columns, order, forward, blocks), pairs) +
    COST.aside * mains.filter(([from, to]) => columns[from] !== columns[to]).length;

  let columns = blocks.map(() => 0);
  let least = cost(columns);
  let looks = MOST_COMPARED / ((pairs.length + 1) * (blocks.length + pairs.length));
  for (let isBetter = true; isBetter && looks > 0; ) {
    isBetter = false;
    for (const [index, block] of order.entries()) {
      if (looks <= 0) break;
      // Alone, or with all that goes on below it.
      const below = order.slice(index).filter((other) => columns[other] === columns[block]);
      for (const moved of [[block], below]) {
        const count = Math.max(...columns) + 1;
        // Between two columns, at the halves, there is a new one.
        for (let column = -0.5; column <= count - 0.5; column += 0.5) {
          const option = packed(columns.map((own, other) => (moved.includes(other) ? column : own)));
          const own = cost(option);
          looks--;
          if (own < least - 0.01) {
            [columns, least] = [option, own];
            isBetter = true;
          }
        }
      }
    }
  }
  const boxes = placesIn(columns, order, forward, blocks);
  return new Map(blocks.map(({ id }, index) => [id, { x: Math.round(boxes[index]!.x), y: Math.round(boxes[index]!.y) }]));
});

/** The columns numbered from 0, without empty ones. */
function packed(columns: number[]): number[] {
  const used = [...new Set(columns)].sort((a, b) => a - b);
  const numbers = new Map(used.map((column, index) => [column, index]));
  return columns.map((column) => numbers.get(column)!);
}

/** Each step before all that follow it, and the first branch before the others. A flow back to an earlier step is not in `forward`. */
function readingOrder(count: number, pairs: Pair[]): { order: number[]; forward: Pair[] } {
  const next = Array.from({ length: count }, () => new Set<number>());
  const reached = new Set<number>();
  for (const [from, to] of pairs) {
    next[from]!.add(to);
    reached.add(to);
  }
  // Where a logic goes round in a circle, it starts at the first step of the file.
  const steps = Array.from({ length: count }, (_, step) => step);
  const starts = [...steps.filter((step) => !reached.has(step)), ...steps];
  const state = new Map<number, "open" | "finished">();
  const forward = steps.map(() => [] as number[]);
  const visit = (step: number) => {
    state.set(step, "open");
    for (const target of next[step]!) {
      if (state.get(target) === "open") continue;
      forward[step]!.push(target);
      if (!state.has(target)) visit(target);
    }
    state.set(step, "finished");
  };
  const roots = starts.filter((step) => {
    if (state.has(step)) return false;
    visit(step);
    return true;
  });

  // The last ones first, and then all the other way round.
  const order: number[] = [];
  const seen = new Set<number>();
  const follow = (step: number) => {
    if (seen.has(step)) return;
    seen.add(step);
    forward[step]!.toReversed().forEach(follow);
    order.push(step);
  };
  roots.toReversed().forEach(follow);
  return { order: order.toReversed(), forward: forward.flatMap((targets, from) => targets.map((to): Pair => [from, to])) };
}

function placesIn(columns: number[], order: number[], forward: Pair[], blocks: Block[]): Box[] {
  const widths: number[] = [];
  blocks.forEach(({ width }, step) => (widths[columns[step]!] = Math.max(widths[columns[step]!] ?? 0, width)));
  const lefts = [0];
  for (const width of widths) lefts.push(lefts.at(-1)! + width + GAP.column);
  const before = blocks.map(() => [] as number[]);
  for (const [from, to] of forward) before[to]!.push(from);
  const bottoms = widths.map(() => -GAP.row);
  const boxes = new Array<Box>(blocks.length);
  for (const step of order) {
    const { width, height } = blocks[step]!;
    const column = columns[step]!;
    // Beside the one that it follows, with the middles at the same height, or below it in its own column.
    const tops = before[step]!.map((other) => boxes[other]!.y + boxes[other]!.height / 2 - height / 2);
    const y = Math.max(0, bottoms[column]! + GAP.row, ...tops);
    boxes[step] = { x: lefts[column]! + (widths[column]! - width) / 2, y, width, height };
    bottoms[column] = y + height;
  }
  return boxes;
}

function costOf(boxes: Box[], pairs: Pair[]): number {
  const width = Math.max(...boxes.map((box) => box.x + box.width));
  const height = Math.max(...boxes.map((box) => box.y + box.height));
  let sum = EXTENT * Math.max(width / ASPECT, height, SHORT) + (width + height) / 10;
  const middles = boxes.map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }));
  for (const [from, to] of pairs) {
    const [start, end] = [middles[from]!, middles[to]!];
    const right = end.x - start.x;
    sum += Math.abs(right) + Math.abs(end.y - start.y) + (right < -1 ? COST.left : 0);
    const passage = {
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      width: Math.abs(right) + 1,
      height: Math.abs(end.y - start.y) + 1,
    };
    // Straight down or to the side, an arrow would have to go around what is between.
    if (Math.abs(right) > 1 && passage.height > 2) continue;
    sum += COST.between * boxes.filter((box, step) => step !== from && step !== to && overlaps(passage, box)).length;
  }
  const turn = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  pairs.forEach(([one, other], index) => {
    const [a, b] = [middles[one]!, middles[other]!];
    for (const [from, to] of pairs.slice(index + 1)) {
      const [c, d] = [middles[from]!, middles[to]!];
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) sum += COST.crossing;
    }
  });
  return sum;
}
