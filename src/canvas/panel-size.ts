/** The current widths of the side panels. The width they have today is the minimum. */

export const PALETTE_MIN = 248;
export const PANEL_MIN_FLOOR = 288;
export const PANEL_MIN_CAP = 348;
export const CANVAS_MIN = 360;
export const GAP = 12;
export const STEP = 16;
export const STEP_LARGE = 64;

export const WIDTH_KEY = {
  palette: "boxspec-palette-width",
  panel: "boxspec-panel-width",
} as const;

export type Side = keyof typeof WIDTH_KEY;

/** The panel width of today: clamp(288px, 24vw, 348px). */
export function panelMin(viewport: number): number {
  return Math.round(Math.min(PANEL_MIN_CAP, Math.max(PANEL_MIN_FLOOR, viewport * 0.24)));
}

export function minOf(side: Side, viewport: number): number {
  return side === "palette" ? PALETTE_MIN : panelMin(viewport);
}

/**
 * At most half the viewport, and never so wide that the drawing has less than about 360px.
 * The other panel, when it is open, keeps its own width.
 */
export function maxOf(side: Side, viewport: number, other: number, otherOpen: boolean): number {
  const min = minOf(side, viewport);
  const taken = GAP * 4 + CANVAS_MIN + (otherOpen ? other : 0);
  return Math.round(Math.max(min, Math.min(viewport * 0.5, viewport - taken)));
}

export function clampWidth(width: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(width)));
}

export function readStored(side: Side): number | undefined {
  try {
    const raw = localStorage.getItem(WIDTH_KEY[side]);
    if (raw === null || raw === "") return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function writeStored(side: Side, width: number | undefined): void {
  try {
    if (width === undefined) localStorage.removeItem(WIDTH_KEY[side]);
    else localStorage.setItem(WIDTH_KEY[side], String(Math.round(width)));
  } catch {
    // Then the width is only for now.
  }
}
