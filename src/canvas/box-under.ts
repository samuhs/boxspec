import type { Point } from "./arrow-path.js";

/** What of the drawing is at a point of the screen, if nothing covers it: the box on top, or none. */
export function boxUnder({ x, y }: Point): { id: string | undefined } | undefined {
  const places = document.elementsFromPoint(x, y);
  if (!places[0]?.closest(".react-flow")) return undefined;
  const boxes = places.map((place) => place.closest<HTMLElement>(".react-flow__node"));
  return { id: boxes.find((box) => box !== null)?.dataset.id };
}
