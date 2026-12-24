import type { CSSProperties } from "react";
import { BaseEdge, EdgeLabelRenderer, Position, type Edge, type EdgeProps } from "@xyflow/react";
import { arrowPath, type Route } from "./arrow-path.js";

/** How an arrow is drawn, as the author chose. */
export type ArrowLook = {
  paint: CSSProperties | undefined;
  lineWidth: number | undefined;
  textColor: string | undefined;
  /** When it needs a line of the canvas around it, because it passes over the fill of a system. */
  halo: "always" | "selected" | undefined;
};

export type Arrow = ArrowLook & {
  route: Route;
  /** Whether it stays inside one system. */
  isInside: boolean;
  /** What is written on it, and where: from 0, at the start, to 1. */
  text: string;
  textAt: number;
};

export function RelationArrow(props: EdgeProps<Edge<Arrow>>) {
  const { id, sourceX, sourceY, targetX, targetY, targetPosition, data } = props;
  const { route, isInside, text, textAt, paint, lineWidth, textColor, halo } = data!;
  const path = arrowPath({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, route);
  const { x, y } = path.pointAt(textAt);
  const back = targetPosition === Position.Left ? -1 : 1;
  // The head of a thick line is bigger, up to where it fits, and the line ends inside it.
  const head = lineWidth === undefined ? 9 : Math.min(isInside ? 12 : 30, 6 + lineWidth * 2);
  const end = { x: targetX + (lineWidth === undefined ? 0 : back * head * 0.7), y: targetY };
  const line = arrowPath({ x: sourceX, y: sourceY }, end, route);
  return (
    <g className={isInside ? "arrow inside" : "arrow contract"} style={paint}>
      {halo && <path className={`arrow-halo ${halo}`} d={line.d} />}
      {paint && <path className="arrow-glow" d={line.d} />}
      <BaseEdge id={id} path={line.d} interactionWidth={14} />
      <path className="arrow-head" d={`M${targetX},${targetY} l${back * head},${-head / 2} v${head} z`} />
      {text && (
        <EdgeLabelRenderer>
          <span
            className="arrow-text"
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`, color: textColor }}
          >
            {text}
          </span>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
