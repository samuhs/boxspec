import { BaseEdge, EdgeLabelRenderer, Position, type Edge, type EdgeProps } from "@xyflow/react";
import { arrowPath, type Route } from "./arrow-path.js";

export type Arrow = {
  route: Route;
  /** Whether it stays inside one system. */
  isInside: boolean;
  /** What is written on it, and where: from 0, at the start, to 1. */
  text: string;
  textAt: number;
};

export function RelationArrow(props: EdgeProps<Edge<Arrow>>) {
  const { id, sourceX, sourceY, targetX, targetY, targetPosition, data } = props;
  const { route, isInside, text, textAt } = data!;
  const path = arrowPath({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, route);
  const { x, y } = path.pointAt(textAt);
  const back = targetPosition === Position.Left ? -1 : 1;
  return (
    <g className={isInside ? "arrow inside" : "arrow contract"}>
      <BaseEdge id={id} path={path.d} interactionWidth={14} />
      <path className="arrow-head" d={`M${targetX},${targetY} l${back * 9},-4.500 v9 z`} />
      {text && (
        <EdgeLabelRenderer>
          <span className="arrow-text" style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
            {text}
          </span>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
