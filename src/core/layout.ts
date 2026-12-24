import type { Diagram } from "./diagram.js";
import { isObject } from "./json-text.js";
import { readStyleValue, STYLE_FIELDS, type Style } from "./style.js";

// All that an entry of `layout` means, and what is ignored in it: the format accepts anything there, so what is wrong
// is left out here, as if it was not in the file. What a style can have is in style.ts.

/** Where something is drawn. */
export interface Drawn {
  /** Only with both numbers. */
  position?: { x: number; y: number };
  /** Of the frame of a project. */
  width?: number;
  height?: number;
  isCollapsed: boolean;
}

/** From here on, a number is a mistake in the file. An operation can write one, and the drawing ignores it too. */
const TOO_FAR = 1e6;

export function drawnOf(diagram: Diagram, id: string): Drawn {
  const { x, y, width, height, collapsed } = entryOf(diagram, id);
  const isUsable = (value: unknown): value is number => typeof value === "number" && value < TOO_FAR;
  const isPlace = (value: unknown): value is number => isUsable(value) && value > -TOO_FAR;
  return {
    ...(isPlace(x) && isPlace(y) && { position: { x, y } }),
    ...(isUsable(width) && { width }),
    ...(isUsable(height) && { height }),
    isCollapsed: collapsed === true,
  };
}

/** The style of an element, item, shape, project, relation or flow. */
export function styleOf(diagram: Diagram, id: string): Style {
  const entry = entryOf(diagram, id);
  return Object.fromEntries(
    STYLE_FIELDS.flatMap((field) => {
      const read = Object.hasOwn(entry, field) ? readStyleValue(field, entry[field]) : undefined;
      return read?.ok ? [[field, read.value]] : [];
    }),
  );
}

/** What is written about something, right or wrong, for whoever changes it or shows it as it is. */
export function entryOf({ layout }: Diagram, id: string): Record<string, unknown> {
  const entry = layout && Object.hasOwn(layout, id) ? layout[id] : undefined;
  return isObject(entry) ? entry : {};
}

/** The diagram as it would be with other entries, to see a change before it is saved. */
export function withEntries(diagram: Diagram, entries: Record<string, unknown>): Diagram {
  return { ...diagram, layout: { ...diagram.layout, ...entries } };
}
