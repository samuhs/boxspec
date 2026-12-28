export const LINE_TYPES = ["solid", "dashed", "dotted"] as const;
export type LineType = (typeof LINE_TYPES)[number];

/** How an arrow goes from one end to the other. Without a choice, it is curved. */
export const LINE_SHAPES = ["curved", "elbow", "straight"] as const;
export type LineShape = (typeof LINE_SHAPES)[number];

/** In pixels of the drawing. */
const LINE_WIDTH = { min: 1, max: 8 };

/** How the author wants something to be drawn. What is not here is drawn as always. */
export interface Style {
  /** As "#rrggbb", like the other colors. */
  fillColor?: string;
  lineColor?: string;
  textColor?: string;
  lineType?: LineType;
  lineWidth?: number;
  /** Only of an arrow. Without it, the arrow has the one of the drawing. */
  lineShape?: LineShape;
}

export const STYLE_FIELDS = ["fillColor", "lineColor", "textColor", "lineType", "lineWidth", "lineShape"] as const;
export type StyleField = (typeof STYLE_FIELDS)[number];

export function isStyleField(field: string): field is StyleField {
  return (STYLE_FIELDS as readonly string[]).includes(field);
}

type Read<Value> = { ok: true; value: Value } | { ok: false; reason: string };

/**
 * A color that the author wrote, as "#rrggbb". Nothing else ever gets to the page, so that no text
 * of a file can be more than a color there.
 */
function readColor(written: unknown): Read<string> {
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

function readOneOf<Value extends string>(values: readonly Value[], written: unknown): Read<Value> {
  const value = values.find((one) => one === written);
  return value ? { ok: true, value } : { ok: false, reason: `Use one of: ${values.join(", ")}.` };
}

function readLineWidth(written: unknown): Read<number> {
  const { min, max } = LINE_WIDTH;
  const isOne = typeof written === "number" && written >= min && written <= max;
  return isOne ? { ok: true, value: written } : { ok: false, reason: `Use a number from ${min} to ${max}.` };
}

/** What the drawing can use of a value written in a file or in the page, or why it cannot. */
export function readStyleValue(field: StyleField, written: unknown): Read<string | number> {
  if (field === "lineType") return readOneOf(LINE_TYPES, written);
  if (field === "lineShape") return readOneOf(LINE_SHAPES, written);
  return field === "lineWidth" ? readLineWidth(written) : readColor(written);
}

/** Why a field of a style is not for an arrow, or is only for one. */
export function whyNotFor(field: StyleField, isArrow: boolean): string | undefined {
  if (field === "fillColor" && isArrow) return "An arrow has no fill.";
  if (field === "lineShape" && !isArrow) return "Only a relation or a flow has a line shape.";
  return undefined;
}
