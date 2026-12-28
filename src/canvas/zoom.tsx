import { useReactFlow, useViewport } from "@xyflow/react";
import { IconButton } from "./icon-button.js";
import { useView, viewChoice } from "./view.js";

export const ZOOM = { min: 0.05, max: 2 };

export interface ZoomActions {
  /** 1 is the real size. */
  level: number;
  canGoIn: boolean;
  canGoOut: boolean;
  in: () => void;
  out: () => void;
  reset: () => void;
  fit: () => void;
}

export function useZoom(): ZoomActions {
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom: level } = useViewport();
  const { fit } = useView();
  const choosing = (action: () => void, isAuthors = true) => () => {
    viewChoice.isAuthors = isAuthors;
    action();
  };
  return {
    level,
    canGoIn: level < ZOOM.max,
    canGoOut: level > ZOOM.min,
    in: choosing(() => void zoomIn()),
    out: choosing(() => void zoomOut()),
    reset: choosing(() => void zoomTo(1)),
    fit: choosing(fit, false), // The author wants to see it all, and what arrives too.
  };
}

export function Zoom() {
  const zoom = useZoom();
  const shown = `${Math.round(zoom.level * 100)}%`;
  return (
    <div className="zoom" role="toolbar" aria-label="Zoom">
      <IconButton icon="zoomOut" label="Zoom Out" tip="above" disabled={!zoom.canGoOut} onClick={zoom.out} />
      <button type="button" className="zoom-level" aria-label={`Zoom ${shown}. Go to 100%`} onClick={zoom.reset}>
        {shown}
      </button>
      <IconButton icon="zoomIn" label="Zoom In" tip="above" disabled={!zoom.canGoIn} onClick={zoom.in} />
      <IconButton icon="fit" label="Fit View" tip="corner" onClick={zoom.fit} />
    </div>
  );
}
