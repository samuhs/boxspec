import type { Box, Point } from "./box.js";
import type { Port } from "./generic-shape.js";

/** The outline of a box, for a line that does not end in the middle of a side. */
export type Outline = "rectangle" | "circle" | "diamond" | "triangle";

/** One side of a box where a line with straight stretches can end, more or less in its middle. */
export interface LineEnd {
  side: Port["side"];
  /** What the line has to be out of before it turns: for an item, its whole system. */
  box: Box;
  /** Where it ends along the side, if nothing else does: y on the left and right, and x at the top and bottom. */
  at: number;
  /** How far along the side it can end, to leave room for others. */
  min: number;
  max: number;
  /** Where the outline is, for a place along the side. */
  touch(at: number): Point;
  /** Whether the outline is not a straight side, so that its middle is where a line should end. */
  isPointed: boolean;
  /** How much longer a line may be to not end here. */
  cost: number;
}

/** From the corner of a box to the first line. */
const CORNER = 9;

/** `shift` is how far from the middle of the side a single line ends. */
export function lineEnd(side: Port["side"], touched: Box, box: Box, outline: Outline, middle: number, shift = 0): LineEnd {
  const { x, y, width, height } = touched;
  const isSideways = side === "left" || side === "right";
  const [start, length] = isSideways ? [y, height] : [x, width];
  const half = Math.max(0, outline === "rectangle" ? Math.min(middle - start, start + length - middle) - CORNER : length * 0.22);
  const far = side === "right" || side === "bottom";
  return {
    side,
    box,
    at: middle + Math.min(half, Math.max(-half, shift)),
    min: middle - half,
    max: middle + half,
    touch: (at) => {
      const inset = insetOf(outline, side, at - start, touched);
      if (isSideways) return { x: far ? x + width - inset : x + inset, y: at };
      return { x: at, y: far ? y + height - inset : y + inset };
    },
    isPointed: outline !== "rectangle",
    cost: 0,
  };
}

/** How far inside the box the outline is, `along` one of its sides. */
function insetOf(outline: Outline, side: Port["side"], along: number, { width, height }: Box): number {
  const isSideways = side === "left" || side === "right";
  const [length, depth] = isSideways ? [height, width] : [width, height];
  const off = Math.abs(along - length / 2);
  switch (outline) {
    case "rectangle":
      return 0;
    case "circle":
      return depth / 2 - Math.sqrt(Math.max(0, (length / 2) ** 2 - off ** 2));
    case "diamond":
      return (off / length) * depth;
    case "triangle":
      // Its point is at the top, and its base is the whole bottom.
      if (side === "bottom") return 0;
      return isSideways ? (1 - along / height) * (width / 2) : (off / (width / 2)) * height;
  }
}
