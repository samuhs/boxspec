import { NodeResizeControl, type Node, type NodeProps } from "@xyflow/react";
import { createContext, useContext, useMemo, type CSSProperties } from "react";
import type { Box } from "./box.js";
import { LEAST_FRAME } from "./frame-box.js";
import { isFilled } from "./paint.js";
import { ShapeIcon } from "./shapes.js";

export type ProjectNode = Node<{ name: string; paint: CSSProperties | undefined }, "project">;

/** What resizing a frame does. Undefined while nothing can be changed. */
export const Resizing = createContext<
  { onResize: (id: string, frame: Box) => void; onEnd: (id: string, frame: Box) => void } | undefined
>(undefined);

const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;

/** Only its border and its name are there for the mouse. Inside, it is at what is behind: the drawing. */
export function ProjectFrame({ id, data: { name, paint }, selected, width = 0, height = 0 }: NodeProps<ProjectNode>) {
  const resizing = useContext(Resizing);
  const handlers = useMemo(
    () => ({
      onResize: (_: unknown, { x, y, width, height }: Box) => resizing?.onResize(id, { x, y, width, height }),
      onResizeEnd: (_: unknown, { x, y, width, height }: Box) => resizing?.onEnd(id, { x, y, width, height }),
    }),
    [id, resizing],
  );
  return (
    <div className={`project-frame ${isFilled(paint) ? "filled" : ""}`} style={paint}>
      <svg className="project-border" width={width} height={height} aria-hidden="true">
        <rect className="grip" width={width} height={height} rx="16" />
        <rect className="border" width={width} height={height} rx="16" />
      </svg>
      <p className="project-name" title={name}>
        <ShapeIcon shape="project" />
        <span>{name}</span>
      </p>
      {selected &&
        resizing &&
        CORNERS.map((corner) => (
          <NodeResizeControl
            key={corner}
            className="corner"
            position={corner}
            minWidth={LEAST_FRAME.width}
            minHeight={LEAST_FRAME.height}
            {...handlers}
          />
        ))}
    </div>
  );
}
