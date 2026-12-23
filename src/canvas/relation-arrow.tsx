import { BaseEdge, EdgeLabelRenderer, getBezierPath, Position, type Edge, type EdgeProps } from "@xyflow/react";

export type Arrow = {
  /** What is written on it. */
  text: string;
  /** Whether it stays inside one system. */
  isInside: boolean;
  /**
   * How it goes round the right side instead of straight to the other end: inside a system, the
   * distance from its items; outside, the position of the turn.
   */
  detour: number | undefined;
};

export function RelationArrow(props: EdgeProps<Edge<Arrow>>) {
  const { id, sourceX, sourceY, targetX, targetY, targetPosition, data } = props;
  const { text, isInside, detour } = data!;
  let path: string;
  let labelX: number;
  let labelY: number;
  if (detour === undefined) {
    [path, labelX, labelY] = getBezierPath(props);
  } else {
    labelX = isInside ? Math.max(sourceX, targetX) + detour : detour;
    labelY = (sourceY + targetY) / 2;
    path = roundTrip(sourceX, sourceY, targetX, targetY, labelX);
  }
  const back = targetPosition === Position.Left ? -1 : 1;
  return (
    <g className={isInside ? "arrow inside" : "arrow contract"}>
      <BaseEdge id={id} path={path} interactionWidth={14} />
      <path className="arrow-head" d={`M${targetX},${targetY} l${back * 9},-4.500 v9 z`} />
      {text && (
        <EdgeLabelRenderer>
          <span className="arrow-text" style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
            {text}
          </span>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}

/** Out to `turnX`, along it and back, with round corners. */
function roundTrip(sourceX: number, sourceY: number, targetX: number, targetY: number, turnX: number): string {
  const down = targetY >= sourceY ? 1 : -1;
  const corner = Math.min(6, Math.abs(targetY - sourceY) / 2);
  return [
    `M${sourceX},${sourceY}`,
    `H${turnX - corner}`,
    `Q${turnX},${sourceY} ${turnX},${sourceY + down * corner}`,
    `V${targetY - down * corner}`,
    `Q${turnX},${targetY} ${turnX - corner},${targetY}`,
    `H${targetX}`,
  ].join(" ");
}
