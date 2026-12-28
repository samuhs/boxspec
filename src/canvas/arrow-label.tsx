import { EdgeLabelRenderer, useViewport } from "@xyflow/react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { arrowLabelTransform } from "./label-scale.js";

interface Props {
  x: number;
  y: number;
  className: string;
  color: string | undefined;
  title?: string | undefined;
  /** Whether it can be over the frame of a project. On a curve it is as always: a frame hides it, as a box does. */
  isOverFrames: boolean;
  children: ReactNode;
}

interface Place {
  x: number;
  y: number;
  hidden: boolean;
  key: string;
}

/** Screen pixels to try, so a readable label can sit beside the arrow instead of on a box. */
const NUDGES: [number, number][] = [
  [0, 0],
  [0, -22],
  [0, 22],
  [0, -44],
  [0, 44],
  [-28, 0],
  [28, 0],
  [0, -66],
  [0, 66],
  [-56, 0],
  [56, 0],
  [-28, -22],
  [28, -22],
  [-28, 22],
  [28, 22],
];

/** The text of an arrow, kept readable when the drawing is zoomed out, and hidden if it would cover a box. */
export function ArrowLabel({ x, y, className, color, title, isOverFrames, children }: Props) {
  const { zoom } = useViewport();
  const label = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<Place>({ x: 0, y: 0, hidden: false, key: "" });
  const key = `${zoom}:${x}:${y}`;

  useLayoutEffect(() => {
    const element = label.current;
    if (!element) return;
    // A new zoom or place starts from the arrow, then the next layout can nudge.
    if (place.key !== key) {
      setPlace({ x: 0, y: 0, hidden: false, key });
      return;
    }
    if (place.hidden || place.x !== 0 || place.y !== 0) return;
    const box = element.getBoundingClientRect();
    const nodes = [...document.querySelectorAll(isOverFrames ? ".react-flow__node:not(.react-flow__node-project)" : ".react-flow__node")].map((node) => node.getBoundingClientRect());
    if (!nodes.some((node) => overlaps(box, node))) return;
    const found = NUDGES.map(([dx, dy]) => ({ dx, dy, moved: shift(box, dx, dy) })).find(
      ({ moved }) => !nodes.some((node) => overlaps(moved, node)),
    );
    if (!found) setPlace({ x: 0, y: 0, hidden: true, key });
    else setPlace({ x: found.dx / zoom, y: found.dy / zoom, hidden: false, key });
  }, [zoom, key, place, isOverFrames]);

  const style: CSSProperties = {
    transform: arrowLabelTransform(x + place.x, y + place.y, zoom),
    color,
    ...(place.hidden && { visibility: "hidden" }),
  };

  return (
    <EdgeLabelRenderer>
      <span ref={label} className={className} title={title} style={style}>
        {children}
      </span>
    </EdgeLabelRenderer>
  );
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function shift(box: DOMRect, dx: number, dy: number): Rect {
  return { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
}

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
