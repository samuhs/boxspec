import type { Diagram } from "./diagram.js";
import { isObject } from "./json-text.js";
import { formatPath } from "./path.js";
import { isSystem } from "./resolved-diagram.js";

export const LINE_TYPES = ["solid", "dashed", "dotted"] as const;
export type LineType = (typeof LINE_TYPES)[number];

/** In pixels of the drawing. */
export const LINE_WIDTH = { min: 1, max: 8 };

/** How the author wants something to be drawn. What is not here is drawn as always. */
export interface Style {
  /** As "#rrggbb", like the other colors. */
  fillColor?: string;
  lineColor?: string;
  textColor?: string;
  lineType?: LineType;
  lineWidth?: number;
}

export const STYLE_FIELDS = ["fillColor", "lineColor", "textColor", "lineType", "lineWidth"] as const;
export type StyleField = (typeof STYLE_FIELDS)[number];

export function isStyleField(field: string): field is StyleField {
  return (STYLE_FIELDS as readonly string[]).includes(field);
}

type Read<Value> = { ok: true; value: Value } | { ok: false; reason: string };

/**
 * A color that the author wrote, as "#rrggbb". Nothing else ever gets to the page, so that no text
 * of a file can be more than a color there.
 */
export function readColor(written: unknown): Read<string> {
  const text = typeof written === "string" ? written.trim().toLowerCase() : "";
  const [, hex] = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text) ?? [];
  if (hex) return { ok: true, value: `#${hex.length === 3 ? hex.replace(/./g, "$&$&") : hex}` };
  const inside = /^rgb\(([^()]*)\)$/.exec(text)?.[1] ?? text;
  const numbers = /^(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})$/.exec(inside.trim())?.slice(1).map(Number);
  if (numbers) {
    if (numbers.some((number) => number > 255)) return { ok: false, reason: "Each number of an RGB color goes from 0 to 255." };
    return { ok: true, value: `#${numbers.map((number) => number.toString(16).padStart(2, "0")).join("")}` };
  }
  if (/^#(?:[0-9a-f]{4}|[0-9a-f]{8})$|^rgba\(|^(?:transparent|none)$/.test(text)) {
    return { ok: false, reason: "A color cannot be transparent. Use hex with 3 or 6 digits, or RGB with 3 numbers." };
  }
  const shown = text.length > 60 ? `${text.slice(0, 60)}…` : text;
  const what = text ? `${JSON.stringify(shown)} is not a color.` : "This is not a color.";
  return { ok: false, reason: `${what} Use hex, such as #dde8fc, or RGB, such as 10, 20, 30.` };
}

function readLineType(written: unknown): Read<LineType> {
  const value = LINE_TYPES.find((type) => type === written);
  return value ? { ok: true, value } : { ok: false, reason: `Use one of: ${LINE_TYPES.join(", ")}.` };
}

function readLineWidth(written: unknown): Read<number> {
  const { min, max } = LINE_WIDTH;
  const isOne = typeof written === "number" && written >= min && written <= max;
  return isOne ? { ok: true, value: written } : { ok: false, reason: `Use a number from ${min} to ${max}.` };
}

/** What the drawing can use of a value written in a file or in the page, or why it cannot. */
export function readStyleValue(field: StyleField, written: unknown): Read<string | number> {
  if (field === "lineType") return readLineType(written);
  return field === "lineWidth" ? readLineWidth(written) : readColor(written);
}

/** The style of an element, item, shape, project, relation or flow. What is written wrong in the file is left out. */
export function styleOf({ layout }: Diagram, id: string): Style {
  const entry = layout && Object.hasOwn(layout, id) ? layout[id] : undefined;
  if (!isObject(entry)) return {};
  return Object.fromEntries(
    STYLE_FIELDS.flatMap((field) => {
      const read = Object.hasOwn(entry, field) ? readStyleValue(field, entry[field]) : undefined;
      return read?.ok ? [[field, read.value]] : [];
    }),
  );
}

export const NO_FILL = "An arrow has no fill.";

export function isArrowId({ relations = [], flows = [] }: Diagram, id: string): boolean {
  return [...relations, ...flows].some((arrow) => arrow.id === id);
}

/** The styles that the drawing ignores, in words for whoever wrote the file. They never make a diagram invalid. */
export function listStyleWarnings(diagram: Diagram): string[] {
  const { elements, shapes = [], projects = [], relations = [], flows = [], layout = {} } = diagram;
  const items = elements.filter(isSystem).flatMap((system) => system.items ?? []);
  const drawn = new Set([...elements, ...items, ...shapes, ...projects, ...relations, ...flows].map(({ id }) => id));
  return Object.entries(layout).flatMap(([id, entry]) => {
    if (!drawn.has(id) || !isObject(entry)) return [];
    return STYLE_FIELDS.filter((field) => Object.hasOwn(entry, field)).flatMap((field) => {
      const read = readStyleValue(field, entry[field]);
      const reason = field === "fillColor" && isArrowId(diagram, id) ? NO_FILL : read.ok ? undefined : read.reason;
      return reason ? [`${formatPath(["layout", id, field])}: ${reason} The drawing ignores it.`] : [];
    });
  });
}
