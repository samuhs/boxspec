import { useReactFlow } from "@xyflow/react";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { isSystem, type Diagram } from "../core/index.js";
import type { Point } from "./box.js";
import { boxesUnder } from "./box-under.js";
import { projectAt } from "./intent.js";
import { foresee, isGeneric, isProject, sizeInDrawing, type Place, type Shape } from "./new-box.js";
import { Outline, ShapeIcon } from "./shapes.js";

/** Less than this is a click with a hand that is not still. */
const THRESHOLD = 5;

interface Drag {
  shape: Shape;
  /** Of the mouse or the finger, on the screen. */
  at: Point;
  /** What a drop would do here, or why not. Undefined where there is no drawing. */
  outcome: ({ result: string } | { reason: string }) | undefined;
  systemId: string | undefined;
}

interface Options {
  diagram: Diagram;
  stopped: string | undefined;
  /** The place is undefined for a click or a key. */
  onDrop: (shape: Shape, place?: Place) => void;
  /** The system or the project that it would go in. */
  onTarget: (id: string | undefined) => void;
}

/** Follows the pointer from the palette to the drawing. It is the same for a mouse, a pen and a finger. */
export function useShapeDrag({ diagram, stopped, onDrop, onTarget }: Options) {
  const { screenToFlowPosition } = useReactFlow();
  const [drag, setDrag] = useState<Drag>();
  const start = useRef<Point>(undefined);
  /** The browser may send a click after a drag. */
  const wasDragged = useRef(false);

  const end = () => {
    start.current = undefined;
    setDrag(undefined);
    onTarget(undefined);
  };
  const isDragging = drag !== undefined;
  useEffect(() => {
    if (!isDragging) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      end();
    };
    addEventListener("keydown", onKey, { capture: true });
    return () => removeEventListener("keydown", onKey, { capture: true });
  }, [isDragging]);

  /** A generic shape stays in the drawing, also over a system, and so does a project. */
  const placeFor = (shape: Shape, point: Point): Place | undefined => {
    const under = placeUnder(diagram, point);
    if (!under || (under.systemId !== undefined && !isGeneric(shape) && !isProject(shape))) return under;
    return { projectId: projectAt(diagram, screenToFlowPosition(point)) };
  };
  const handlersOf = (shape: Shape) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = { x: event.clientX, y: event.clientY };
      wasDragged.current = false;
    },
    onPointerMove: ({ clientX: x, clientY: y }: PointerEvent) => {
      if (!start.current) return;
      if (!isDragging && Math.hypot(x - start.current.x, y - start.current.y) < THRESHOLD) return;
      wasDragged.current = true;
      const under = placeFor(shape, { x, y });
      const outcome = under && (stopped ? { reason: stopped } : foresee(diagram, shape, under));
      setDrag({ shape, at: { x, y }, outcome, systemId: under?.systemId });
      onTarget(outcome && "result" in outcome ? (under?.systemId ?? under?.projectId) : undefined);
    },
    onPointerUp: ({ clientX: x, clientY: y }: PointerEvent) => {
      const under = isDragging && start.current ? placeFor(shape, { x, y }) : undefined;
      end();
      if (under) onDrop(shape, { ...under, middle: screenToFlowPosition({ x, y }) });
    },
    onPointerCancel: end,
    onLostPointerCapture: () => start.current && end(),
    onClick: ({ detail }: MouseEvent) => {
      // A key has no detail, and is never the end of a drag.
      if (detail === 0 || !wasDragged.current) onDrop(shape);
      wasDragged.current = false;
    },
  });
  return { drag, handlersOf };
}

/**
 * The system at a point of the drawing, if there is one, even behind a generic shape, because nothing
 * goes in a shape. Undefined outside the drawing.
 */
function placeUnder(diagram: Diagram, point: Point): Pick<Place, "systemId"> | undefined {
  const under = boxesUnder(point);
  if (!under) return undefined;
  const box = under.find((id) => !diagram.shapes?.some((shape) => shape.id === id));
  const holds = ({ id, items = [] }: { id: string; items?: { id: string }[] | undefined }) =>
    id === box || items.some((item) => item.id === box);
  return { systemId: diagram.elements.filter(isSystem).find(holds)?.id };
}

/** The shape in the hand of the author: the size that it will have in the drawing, and what a drop would do. */
export function DropPreview({ drag, diagram, zoom }: { drag: Drag; diagram: Diagram; zoom: number }) {
  const { shape, at, outcome, systemId } = drag;
  const isAccepted = outcome && "result" in outcome;
  const size = isAccepted && systemId === undefined ? sizeInDrawing(diagram, shape) : undefined;
  return (
    <div className="drop" style={{ translate: `${at.x}px ${at.y}px` }} aria-hidden="true">
      {size && (
        <div className="drop-outline" style={{ scale: zoom, width: size.width, height: size.height }}>
          <Outline shape={shape.id} {...size} />
        </div>
      )}
      <ShapeIcon shape={shape.id} />
      {outcome && (
        <p className={isAccepted ? undefined : "drop-reason"}>{"result" in outcome ? outcome.result : outcome.reason}</p>
      )}
    </div>
  );
}
