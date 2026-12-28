import { useReactFlow, type FitViewOptions } from "@xyflow/react";
import { useMemo } from "react";

/** The part of the drawing that nothing covers, in pixels of the screen. */
interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What floats over the drawing, and the side where it is. */
const COVERS = [
  [".palette", "left"],
  [".panel", "right"],
  [".dock", "bottom"],
  [".mode-hint", "top"],
  [".closed-panel", "top"],
] as const;
/** Between the drawing and what is around it. */
const MARGIN = 24;
/** At the two sides, for the arrows that go round the boxes. */
const SIDE_MARGIN = 44;
/** Room for the line around a selected box. */
const EDGE = 8;
/** With less than this between the panels, the boxes would be too small to read. They go under the panels instead. */
const LEAST = 240;

function wholeArea(): Area | undefined {
  return document.querySelector("main")?.getBoundingClientRect();
}

export function freeArea(): Area {
  const whole = wholeArea() ?? { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const free = { left: whole.left, top: whole.top, right: whole.right, bottom: whole.bottom };
  for (const [selector, side] of COVERS) {
    const cover = document.querySelector(selector)?.getBoundingClientRect();
    if (!cover || cover.width === 0) continue;
    if (side === "left") free.left = cover.right;
    if (side === "right") free.right = cover.left;
    if (side === "bottom") free.bottom = cover.top;
    if (side === "top") free.top = Math.max(free.top, cover.bottom);
  }
  if (free.right - free.left < LEAST) [free.left, free.right] = [whole.left, whole.right];
  if (free.bottom - free.top < LEAST / 2) [free.top, free.bottom] = [whole.top, whole.bottom];
  return free;
}

/** To show the whole drawing in what is free now. */
export function fitOptions(): FitViewOptions {
  const whole = wholeArea();
  if (!whole) return { maxZoom: 1 };
  const free = freeArea();
  const room = (pixels: number, margin = MARGIN) => `${Math.round(pixels + margin)}px` as const;
  return {
    maxZoom: 1,
    padding: {
      left: room(free.left - whole.left, SIDE_MARGIN),
      top: room(free.top - whole.top),
      right: room(whole.right - free.right, SIDE_MARGIN),
      bottom: room(whole.bottom - free.bottom),
    },
  };
}

export function isInFreeArea(box: Area): boolean {
  const free = freeArea();
  return (
    box.left >= free.left + EDGE &&
    box.right <= free.right - EDGE &&
    box.top >= free.top + EDGE &&
    box.bottom <= free.bottom - EDGE
  );
}

/** Whether the author chose what to see, by moving the drawing or with the zoom. There is one drawing in a page. */
export const viewChoice = { isAuthors: false };

/** Does something when the page knows how much is free and where it put the drawing: after the next frame. */
export function afterFrame(action: () => void): () => void {
  let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(action)));
  return () => cancelAnimationFrame(frame);
}

/** How the page moves the drawing for the author. */
export function useView() {
  const { fitView, getViewport, setViewport } = useReactFlow();
  return useMemo(
    () => ({
      fit: () => void fitView(fitOptions()),
      /** Moves the drawing as little as possible for a box to be seen, or its start if it is too big. */
      reveal: (element: Element) => {
        // The browser has scrolled to a box outside the window, and React Flow takes that back later.
        for (let outer = element.parentElement; outer; outer = outer.parentElement) outer.scrollTo(0, 0);
        const box = element.getBoundingClientRect();
        if (isInFreeArea(box)) return;
        const free = freeArea();
        const shift = (start: number, end: number, from: number, to: number) =>
          end - start > to - from || start < from ? from - start : Math.min(0, to - end);
        const { x, y, zoom } = getViewport();
        void setViewport({
          x: x + shift(box.left, box.right, free.left + MARGIN, free.right - MARGIN),
          y: y + shift(box.top, box.bottom, free.top + MARGIN, free.bottom - MARGIN),
          zoom,
        });
      },
    }),
    [fitView, getViewport, setViewport],
  );
}
