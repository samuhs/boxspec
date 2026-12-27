/**
 * How much to grow an arrow label so it stays the same size on the screen when the drawing is zoomed out.
 * At 100% and above the label keeps the size of the drawing.
 */
export function labelScaleOf(zoom: number): number {
  return zoom > 0 && zoom < 1 ? 1 / zoom : 1;
}

/** The transform of an arrow label, centered on its place and kept readable when zoomed out. */
export function arrowLabelTransform(x: number, y: number, zoom: number): string {
  const scale = labelScaleOf(zoom);
  const place = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
  return scale === 1 ? place : `${place} scale(${scale})`;
}
