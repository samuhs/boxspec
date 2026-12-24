import { EdgeLabelRenderer, type Edge, type EdgeProps } from "@xyflow/react";
import { ArrowLine, type ArrowLook } from "./arrow-line.js";
import type { FlowPath } from "./flow-path.js";

export type FlowData = ArrowLook & {
  path: FlowPath;
  /** What is written on it, as much as fits, and all of it. */
  text: string;
  label: string | undefined;
  /** Where the text is: from 0, at the start, to 1. */
  textAt: number;
};

/** The drawing already knows where it ends in the outline of each shape, so the places of React Flow are not used. */
export function FlowArrow({ id, data }: EdgeProps<Edge<FlowData>>) {
  const { path, text, label, textAt, paint, lineWidth, textColor } = data!;
  const { x, y } = path.pointAt(textAt);
  return (
    <g className="arrow flow" style={paint}>
      <ArrowLine id={id} d={path.d} look={data!} />
      <path className="flow-head" d={path.head(lineWidth === undefined ? 1 : 0.5 + lineWidth / 3)} />
      {text && (
        <EdgeLabelRenderer>
          <span
            className="arrow-text flow-text"
            title={label}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`, color: textColor }}
          >
            {text}
          </span>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
