export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Where something is in the drawing, from its left top corner. */
export interface Box extends Point, Size {}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Around the line from one point to the other, which has no width itself. */
export function between(one: Point, other: Point): Box {
  const [width, height] = [Math.abs(one.x - other.x), Math.abs(one.y - other.y)];
  return { x: Math.min(one.x, other.x), y: Math.min(one.y, other.y), width: width || 0.1, height: height || 0.1 };
}

/** The smallest box with both. */
export function union(first: Box, second: Box): Box {
  const [x, y] = [Math.min(first.x, second.x), Math.min(first.y, second.y)];
  const right = Math.max(first.x + first.width, second.x + second.width);
  const bottom = Math.max(first.y + first.height, second.y + second.height);
  return { x, y, width: right - x, height: bottom - y };
}

export function middleOf({ x, y, width, height }: Box): Point {
  return { x: x + width / 2, y: y + height / 2 };
}
