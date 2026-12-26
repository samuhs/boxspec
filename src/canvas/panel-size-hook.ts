import { useEffect, useState } from "react";
import { clampWidth, maxOf, minOf, readStored, writeStored, type Side } from "./panel-size.js";

/** Widths of the two side panels, restored from localStorage and kept inside the current min and max. */
export function usePanelWidths(hasPalette: boolean, hasPanel: boolean) {
  const [viewport, setViewport] = useState(() => innerWidth);
  const [wanted, setWanted] = useState(() => ({
    palette: readStored("palette"),
    panel: readStored("panel"),
  }));

  useEffect(() => {
    const onResize = () => setViewport(innerWidth);
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);

  const paletteMin = minOf("palette", viewport);
  const panelMin = minOf("panel", viewport);
  const paletteGuess = clampWidth(wanted.palette ?? paletteMin, paletteMin, maxOf("palette", viewport, panelMin, hasPanel));
  const panelGuess = clampWidth(wanted.panel ?? panelMin, panelMin, maxOf("panel", viewport, paletteGuess, hasPalette));
  const paletteMax = maxOf("palette", viewport, panelGuess, hasPanel);
  const panelMax = maxOf("panel", viewport, paletteGuess, hasPalette);
  const palette = clampWidth(wanted.palette ?? paletteMin, paletteMin, paletteMax);
  const panel = clampWidth(wanted.panel ?? panelMin, panelMin, panelMax);

  const change = (side: Side, width: number) => {
    const min = minOf(side, viewport);
    const max = side === "palette" ? paletteMax : panelMax;
    const next = clampWidth(width, min, max);
    setWanted((current) => ({ ...current, [side]: next }));
    writeStored(side, next === min ? undefined : next);
  };

  const reset = (side: Side) => {
    setWanted((current) => ({ ...current, [side]: undefined }));
    writeStored(side, undefined);
  };

  return {
    palette,
    panel,
    paletteMin,
    panelMin,
    paletteMax,
    panelMax,
    change,
    reset,
  };
}
