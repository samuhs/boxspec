import { useReactFlow, useViewport } from "@xyflow/react";
import { IconButton } from "./icon-button.js";
import { useView } from "./view.js";

export const ZOOM = { min: 0.05, max: 2 };

export function Zoom() {
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const { fit } = useView();
  const shown = `${Math.round(zoom * 100)}%`;
  return (
    <div className="zoom" role="toolbar" aria-label="Zoom">
      <IconButton icon="zoomOut" label="Zoom Out" tip="above" disabled={zoom <= ZOOM.min} onClick={() => void zoomOut()} />
      <button type="button" className="zoom-level" aria-label={`Zoom ${shown}. Go to 100%`} onClick={() => void zoomTo(1)}>
        {shown}
      </button>
      <IconButton icon="zoomIn" label="Zoom In" tip="above" disabled={zoom >= ZOOM.max} onClick={() => void zoomIn()} />
      <IconButton icon="fit" label="Fit View" tip="corner" onClick={fit} />
    </div>
  );
}
