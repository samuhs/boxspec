import { EdgeLabelRenderer, Position, type Edge, type EdgeProps } from "@xyflow/react";
import { ArrowLine, type ArrowLook } from "./arrow-line.js";
import { arrowPath, type Route } from "./arrow-path.js";

export type Arrow = ArrowLook & {
  route: Route;
  /** Whether it stays inside one system. */
  isInside: boolean;
  /** What is written on it, and where: from 0, at the start, to 1. */
  text: string;
  textAt: number;
  verdict?: "confirma" | "refuta" | "inconclusivo" | undefined;
  duplicate?: boolean | undefined;
};

const GLYPH = { confirma: "✓", refuta: "×", inconclusivo: "?" } as const;

export function RelationArrow(props: EdgeProps<Edge<Arrow>>) {
  const { id, sourceX, sourceY, targetX, targetY, targetPosition, data } = props;
  const { route, isInside, text, textAt, paint, lineWidth, textColor, verdict, duplicate } = data!;
  const path = arrowPath({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, route);
  const { x, y } = path.pointAt(textAt);
  const back = targetPosition === Position.Left ? -1 : 1;
  // The head of a thick line is bigger, up to where it fits, and the line ends inside it.
  const head = lineWidth === undefined ? 9 : Math.min(isInside ? 12 : 30, 6 + lineWidth * 2);
  const end = { x: targetX + (lineWidth === undefined ? 0 : back * head * 0.7), y: targetY };
  const line = arrowPath({ x: sourceX, y: sourceY }, end, route);
  return (
    <g
      className={`${isInside ? "arrow inside" : "arrow contract"}${duplicate ? " duplicate-verdict" : ""}`}
      style={paint}
      {...(verdict && { "data-verdict": verdict })}
    >
      <ArrowLine id={id} d={line.d} look={data!} />
      <path className="arrow-head" d={`M${targetX},${targetY} l${back * head},${-head / 2} v${head} z`} />
      {text && (
        <EdgeLabelRenderer>
          <span
            className={`arrow-text${duplicate ? " duplicate-verdict" : ""}`}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`, color: textColor }}
          >
            {verdict && (
              <span className="verdict-glyph" aria-hidden="true">
                {GLYPH[verdict]}
              </span>
            )}
            {text}
          </span>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
