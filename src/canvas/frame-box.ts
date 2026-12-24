import type { Diagram } from "../core/index.js";
import { overlaps, type Point } from "./arrow-path.js";
import type { Box } from "./placement.js";

/** Between the frame of a project and what is in it: the name goes at the top, and the tags of the shapes below them. */
export const FRAME_ROOM = { side: 24, top: 52, bottom: 34 };
/** Of a frame that the author did not size yet, with nothing in it. */
export const NEW_FRAME = { width: 520, height: 320 };
export const LEAST_FRAME = { width: 180, height: 110 };

/** A frame around boxes, or undefined without any. */
export function around(boxes: Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const left = Math.min(...boxes.map(({ x }) => x)) - FRAME_ROOM.side;
  const top = Math.min(...boxes.map(({ y }) => y)) - FRAME_ROOM.top;
  const right = Math.max(...boxes.map(({ x, width }) => x + width)) + FRAME_ROOM.side;
  const bottom = Math.max(...boxes.map(({ y, height }) => y + height)) + FRAME_ROOM.bottom;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The smallest box with all of them. */
export function union(first: Box | undefined, second: Box): Box {
  if (!first) return second;
  const [x, y] = [Math.min(first.x, second.x), Math.min(first.y, second.y)];
  const right = Math.max(first.x + first.width, second.x + second.width);
  const bottom = Math.max(first.y + first.height, second.y + second.height);
  return { x, y, width: right - x, height: bottom - y };
}

export function middleOf({ x, y, width, height }: Box): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

/** The project whose frame has a point in it. Where two frames overlap, `own` if it is one of them, or the last one. */
export function frameAt(frames: Map<string, Box>, point: Point, own?: string): string | undefined {
  const found = [...frames].filter(([, frame]) => overlaps(frame, { ...point, width: 0, height: 0 })).map(([id]) => id);
  return found.find((id) => id === own) ?? found.at(-1);
}

/** What can be in a project, with the one that it is in. */
export function membersIn({ elements, shapes = [] }: Diagram): { id: string; project?: string | undefined }[] {
  return [...elements, ...shapes];
}
