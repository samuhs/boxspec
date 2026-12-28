import { Position, type Edge, type EdgeProps } from "@xyflow/react";
import { ArrowLabel } from "./arrow-label.js";
import { ArrowLine, type ArrowLook } from "./arrow-line.js";
import type { Point } from "./box.js";
import { arrowPath, linePath, towards, type Route } from "./arrow-path.js";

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

/** The head points where the last stretch of the line goes. */
function lineWithHead(points: Point[], size: number, within: number): { d: string; head: string } {
  const [before, tip] = [points.at(-2)!, points.at(-1)!];
  const base = towards(tip, before, size);
  const aside = { x: (tip.y - base.y) / 2, y: (base.x - tip.x) / 2 };
  return {
    d: linePath([...points.slice(0, -1), towards(tip, before, within)]).d,
    head: `M${tip.x},${tip.y} L${base.x + aside.x},${base.y + aside.y} L${base.x - aside.x},${base.y - aside.y} z`,
  };
}

export function RelationArrow(props: EdgeProps<Edge<Arrow>>) {
  const { id, sourceX, sourceY, targetX, targetY, targetPosition, data } = props;
  const { route, isInside, text, textAt, paint, lineWidth, textColor, verdict, duplicate } = data!;
  const path = arrowPath({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, route);
  const { x, y } = path.pointAt(textAt);
  // The head of a thick line is bigger, up to where it fits, and the line ends inside it.
  const size = lineWidth === undefined ? 9 : Math.min(isInside ? 12 : 30, 6 + lineWidth * 2);
  const within = lineWidth === undefined ? 0 : size * 0.7;
  const { d, head } = route.kind === "line" ? lineWithHead(route.points, size, within) : curveWithHead();
  function curveWithHead() {
    const back = targetPosition === Position.Left ? -1 : 1;
    const end = { x: targetX + back * within, y: targetY };
    return {
      d: arrowPath({ x: sourceX, y: sourceY }, end, route).d,
      head: `M${targetX},${targetY} l${back * size},${-size / 2} v${size} z`,
    };
  }
  return (
    <g
      className={`${isInside ? "arrow inside" : "arrow contract"}${duplicate ? " duplicate-verdict" : ""}`}
      style={paint}
      {...(verdict && { "data-verdict": verdict })}
      {...(text && { title: text })}
    >
      <ArrowLine id={id} d={d} look={data!} />
      <path className="arrow-head" d={head} />
      {text && (
        <ArrowLabel
          x={x}
          y={y}
          className={`arrow-text${duplicate ? " duplicate-verdict" : ""}`}
          color={textColor}
          title={text}
          isOverFrames={route.kind === "line"}
        >
          {verdict && (
            <span className="verdict-glyph" aria-hidden="true">
              {GLYPH[verdict]}
            </span>
          )}
          {text}
        </ArrowLabel>
      )}
    </g>
  );
}
