import { BaseEdge, EdgeLabelRenderer, type Edge, type EdgeProps } from "@xyflow/react";
import type { FlowPath } from "./flow-path.js";

export type FlowData = {
  path: FlowPath;
  /** What is written on it, as much as fits, and all of it. */
  text: string;
  label: string | undefined;
  /** Where the text is: from 0, at the start, to 1. */
  textAt: number;
};

/** The drawing already knows where it ends in the outline of each shape, so the places of React Flow are not used. */
export function FlowArrow({ id, data }: EdgeProps<Edge<FlowData>>) {
  const { path, text, label, textAt } = data!;
  const { x, y } = path.pointAt(textAt);
  return (
    <g className="arrow flow">
      <BaseEdge id={id} path={path.d} interactionWidth={14} />
      <path className="flow-head" d={path.head} />
      {text && (
        <EdgeLabelRenderer>
          <span
            className="arrow-text flow-text"
            title={label}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
          >
            {text}
          </span>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
