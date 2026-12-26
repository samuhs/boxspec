import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { STEP, STEP_LARGE, type Side } from "./panel-size.js";

interface Props {
  side: Side;
  value: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
  onReset: () => void;
}

/** The inner edge of a side panel. Drag, arrows, or a double-click change the width. */
export function ResizeHandle({ side, value, min, max, onChange, onReset }: Props) {
  const drag = useRef<{ startX: number; startWidth: number }>(undefined);
  const label = side === "palette" ? "Resize shapes" : "Resize fields";

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta = event.clientX - drag.current.startX;
    onChange(drag.current.startWidth + (side === "palette" ? delta : -delta));
  };

  return (
    <div
      className={`resize-handle ${side}`}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: value };
      }}
      onPointerMove={move}
      onPointerUp={() => {
        drag.current = undefined;
      }}
      onPointerCancel={() => {
        drag.current = undefined;
      }}
      onDoubleClick={onReset}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const step = event.shiftKey ? STEP_LARGE : STEP;
        const grow = side === "palette" ? event.key === "ArrowRight" : event.key === "ArrowLeft";
        onChange(value + (grow ? step : -step));
      }}
    />
  );
}
