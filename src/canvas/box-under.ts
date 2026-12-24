import type { Point } from "./arrow-path.js";

/** The boxes at a point of the screen, from the one on top, or undefined where something covers the drawing. */
export function boxesUnder({ x, y }: Point): string[] | undefined {
  const places = document.elementsFromPoint(x, y);
  if (!places[0]?.closest(".react-flow")) return undefined;
  const ids = places.map((place) => place.closest<HTMLElement>(".react-flow__node")?.dataset.id);
  return [...new Set(ids.filter((id) => id !== undefined))];
}
