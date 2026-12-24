import { useReactFlow, useViewport } from "@xyflow/react";
import { IconButton } from "./icon-button.js";
import { useView } from "./view.js";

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
  return {
    level,
    canGoIn: level < ZOOM.max,
    canGoOut: level > ZOOM.min,
    in: () => void zoomIn(),
    out: () => void zoomOut(),
    reset: () => void zoomTo(1),
    fit,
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
