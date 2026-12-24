import { overlaps, type ArrowPath, type Point } from "./arrow-path.js";
import type { Port } from "./generic-shape.js";
import type { Box } from "./placement.js";

/** One end of a flow: where it can touch a box, and what it must not cross to get there. */
export interface FlowEndPlace {
  ports: Port[];
  /** The box itself. */
  box: Box;
  /** The places where other flows go the other way: out of the box, if this one goes into it. */
  shared: Set<Port["side"]>;
}

/** How a flow is drawn. The arrow points along the last part of it. */
export interface FlowPath extends ArrowPath {
  from: Port;
  to: Port;
  /** For the "d" of the head of the arrow, which is bigger in a thick one. */
  head(scale: number): string;
}

const WAYS_OUT: Record<Port["side"], Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};
const SAMPLES = Array.from({ length: 20 }, (_, index) => (index + 1) / 21);
/** How much longer an arrow may be to leave one of its points out of a box. */
const COST_OF_HIDDEN = 60;
/** And to not arrive where another one leaves, or the other way round, which would read as one line. */
const COST_OF_SHARED = 160;
/** Only the boxes this close to the two ends can be in the way. */
const NEAR = 260;

/**
 * The best of all the ways from one box to another: short, and over as few boxes as it can. `bow` moves
 * it aside, away from others with the same ends.
 */
export function flowPath(from: FlowEndPlace, to: FlowEndPlace, bow: number, obstacles: Box[]): FlowPath {
  const [left, top] = [Math.min(from.box.x, to.box.x) - NEAR, Math.min(from.box.y, to.box.y) - NEAR];
  const right = Math.max(from.box.x + from.box.width, to.box.x + to.box.width) + NEAR;
  const bottom = Math.max(from.box.y + from.box.height, to.box.y + to.box.height) + NEAR;
  const around = { x: left, y: top, width: right - left, height: bottom - top };
  const inTheWay = [...obstacles.filter((box) => overlaps(box, around)), core(from.box), core(to.box)];

  let best: { cost: number; path: FlowPath } | undefined;
  for (const start of from.ports) {
    for (const end of to.ports) {
      if (from.box === to.box && start.side === end.side) continue;
      for (const stretch of [1, 2.2]) {
        const path = curve(start, end, stretch, bow);
        const points = SAMPLES.map((progress) => path.pointAt(progress));
        const hidden = points.filter((point) => {
          const at = { ...point, width: 1, height: 1 };
          return inTheWay.some((box) => overlaps(at, box));
        }).length;
        const all = [start, ...points, end];
        const length = all.slice(1).reduce((sum, { x, y }, index) => sum + Math.hypot(x - all[index]!.x, y - all[index]!.y), 0);
        const shared = Number(from.shared.has(start.side)) + Number(to.shared.has(end.side));
        const cost = length + hidden * COST_OF_HIDDEN + shared * COST_OF_SHARED;
        if (!best || cost < best.cost - 0.01) best = { cost, path };
      }
    }
  }
  return best!.path;
}

/** The middle of a box, which an arrow of its own must not cross. Beside its border, one has to pass. */
function core({ x, y, width, height }: Box): Box {
  return { x: x + width * 0.2, y: y + height * 0.2, width: width * 0.6, height: height * 0.6 };
}

function curve(start: Port, end: Port, stretch: number, bow: number): FlowPath {
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const reach = Math.min(120, Math.max(28, distance * 0.4)) * stretch;
  // To the same side whatever the direction, so that two opposite flows also part.
  const isForward = start.x < end.x || (start.x === end.x && start.y < end.y);
  const side = distance === 0 ? 0 : (isForward ? bow : -bow) / distance;
  const aside = { x: -(end.y - start.y) * side, y: (end.x - start.x) * side };
  const out = (port: Port) => ({
    x: port.x + WAYS_OUT[port.side].x * reach + aside.x,
    y: port.y + WAYS_OUT[port.side].y * reach + aside.y,
  });
  const points = [start, out(start), out(end), end] as const;
  const [a, b, c, d] = points.map(({ x, y }) => `${x},${y}`);
  return {
    from: start,
    to: end,
    d: `M${a} C${b} ${c} ${d}`,
    head: (scale) => head(points[2], end, scale),
    pointAt: (progress) => {
      const rest = 1 - progress;
      const weights = [rest ** 3, 3 * rest ** 2 * progress, 3 * rest * progress ** 2, progress ** 3];
      const sum = (axis: "x" | "y") => points.reduce((total, point, index) => total + point[axis] * weights[index]!, 0);
      return { x: sum("x"), y: sum("y") };
    },
  };
}

/** Two strokes that open backwards from the point of the arrow. */
function head(before: Point, tip: Point, scale: number): string {
  const length = Math.hypot(tip.x - before.x, tip.y - before.y) || 1;
  const along = { x: (tip.x - before.x) / length, y: (tip.y - before.y) / length };
  const back = 8 * scale;
  const stroke = (side: number) => ({ x: tip.x - along.x * back - along.y * side, y: tip.y - along.y * back + along.x * side });
  const [one, other] = [stroke(5 * scale), stroke(-5 * scale)];
  return `M${one.x},${one.y} L${tip.x},${tip.y} L${other.x},${other.y}`;
}
