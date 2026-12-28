import type { CSSProperties } from "react";
import {
  entryOf,
  isArrow,
  isStyleField,
  readStyleValue,
  STYLE_FIELDS,
  styleOf,
  whyNotFor,
  withEntries,
  type Diagram,
  type LineType,
  type Operation,
  type Style,
  type StyleChange,
  type StyleField,
  type Target,
} from "../core/index.js";
import type { Part } from "./fields.js";
import type { FieldDraft } from "./session.js";

/** The page behind the boxes, in light and in dark mode, and what a box has inside without a fill. The same as in styles.css. */
const CANVAS = ["#f3f0ea", "#171614"];
/** What a text is the hardest to read on inside a box: --agent-soft in light and --database-soft in dark, of styles.css. */
const HARDEST_GROUND = ["#fbe3ed", "#2a381b"];

/** What WCAG AA asks of a text. */
const READABLE = 4.5;

function numbersIn(color: string): number[] {
  return [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
}

function luminance(color: string): number {
  const [red, green, blue] = numbersIn(color).map((number) => {
    const part = number / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** From 1, for the same color, to 21. */
function contrast(one: string, other: string): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function mix(color: string, other: string, share: number): string {
  const others = numbersIn(other);
  const mixed = numbersIn(color).map((number, index) => Math.round(number + (others[index]! - number) * share));
  return `#${mixed.map((number) => number.toString(16).padStart(2, "0")).join("")}`;
}

/** The text for a fill. One of these can always be read. */
export function inkOn(fill: string): string {
  const [dark, light] = ["#26221c", "#ffffff"];
  const best = contrast(dark, fill) > contrast(light, fill) ? dark : light;
  return contrast(best, fill) >= READABLE ? best : "#000000";
}

/** For what matters less than the text, as much as it can fade and still be read. */
function softOn(fill: string, ink: string): string {
  const shares = [0.35, 0.28, 0.21, 0.14, 0.07];
  return shares.map((share) => mix(ink, fill, share)).find((soft) => contrast(soft, fill) >= READABLE) ?? ink;
}

/** What the style sheet uses. Whatever is not here has the color of the page. */
type Paint = CSSProperties | undefined;

function compact(values: Record<string, string | number | undefined>): Paint {
  const known = Object.entries(values).filter(([, value]) => value !== undefined);
  return known.length > 0 ? (Object.fromEntries(known) as CSSProperties) : undefined;
}

/** The dashes grow with the line, so that each type looks like itself in any width. */
function strokeOf(type: LineType | undefined, width: number): Record<string, string | undefined> {
  if (type === "dashed") return { "--box-dash": `${width * 2 + 3} ${width * 1.5 + 2}` };
  if (type === "dotted") return { "--box-dash": `0 ${width * 2 + 1.5}`, "--box-cap": "round" };
  return { "--box-dash": type && "none" };
}

/** The variables of a box. `isDashed` says that it is so without a choice of the author. */
export function boxPaint({ fillColor, lineColor, textColor, lineType, lineWidth }: Style, isDashed = false): Paint {
  const ink = textColor ?? (fillColor && inkOn(fillColor));
  const soft = fillColor ? softOn(fillColor, ink!) : ink;
  // What is drawn inside the border must not go away in the fill.
  const isLineLost = fillColor && (!lineColor || contrast(lineColor, fillColor) < 1.5);
  const type = lineType ?? (isDashed && lineWidth ? "dashed" : undefined);
  return compact({
    "--box-fill": fillColor,
    "--box-line": lineColor,
    "--box-text": ink,
    "--box-soft": soft,
    "--box-detail": isLineLost ? soft : lineColor,
    "--box-width": lineWidth && `${lineWidth}px`,
    "--box-border": type,
    ...strokeOf(type, lineWidth ?? 2),
  });
}

/** Whether the author chose a fill. Then what is drawn over it cannot have the colors of the kind. */
export function isFilled(paint: Paint): boolean {
  return paint !== undefined && "--box-fill" in paint;
}

/** The variables of an arrow. One that runs over the fill of a box takes `over`, a color that shows there. */
export function arrowPaint({ lineColor, lineType, lineWidth }: Style, over?: string): Paint {
  return compact({
    "--box-line": lineColor ?? over,
    "--box-width": lineWidth && `${lineWidth}px`,
    ...strokeOf(lineType, lineWidth ?? 2),
  });
}

/** For an arrow that has no color of its own and stays inside a box with this fill. */
export function lineOver(fill: string | undefined): string | undefined {
  return fill && softOn(fill, inkOn(fill));
}

/** Why a choice of the author may be a bad one. It is respected all the same. */
export function warningsOf({ lineColor, textColor, ...style }: Style, isArrow: boolean): string[] {
  const fillColor = isArrow ? undefined : style.fillColor;
  const schemes = ["light", "dark"];
  const warnings: string[] = [];
  const behind = isArrow ? CANVAS : HARDEST_GROUND;
  if (textColor && fillColor) {
    if (contrast(textColor, fillColor) < READABLE) warnings.push("This text is hard to read on this fill.");
  } else if (textColor) {
    const [scheme] = schemes.filter((_, index) => contrast(textColor, behind[index]!) < 3);
    if (scheme) warnings.push(`This text is hard to read in ${scheme} mode${isArrow ? "" : " without a fill"}.`);
  }
  if (lineColor && !fillColor) {
    const [scheme] = schemes.filter((_, index) => contrast(lineColor, behind[index]!) < 1.6);
    if (scheme) warnings.push(`This line is hard to see in ${scheme} mode.`);
  }
  return warnings;
}

export interface Swatch {
  name: string;
  fill: string;
  line: string;
}

/** Each line stands out from the page in both color schemes, and from both fills of its hue. */
const HUES = [
  { name: "Blue", line: "#487cd4", pale: "#dde8fc", dark: "#17305a" },
  { name: "Green", line: "#398d55", pale: "#d2eedc", dark: "#163721" },
  { name: "Yellow", line: "#9b780d", pale: "#faecc0", dark: "#3a300f" },
  { name: "Orange", line: "#c6601c", pale: "#fce3d1", dark: "#4a2812" },
  { name: "Red", line: "#d64e5c", pale: "#fce0e3", dark: "#5d171e" },
  { name: "Purple", line: "#9567ca", pale: "#eee3fb", dark: "#3e2260" },
  { name: "Grey", line: "#757e8e", pale: "#e4e8ef", dark: "#2d3137" },
];

export const PALE = HUES.map(({ name, line, pale }): Swatch => ({ name, fill: pale, line }));
export const DARK = HUES.map(({ name, line, dark }): Swatch => ({ name: `Dark ${name.toLowerCase()}`, fill: dark, line }));

/** Whether any box has a fill. A flow can pass over any of them. */
export function anyFill(diagram: Diagram): boolean {
  return [...diagram.elements, ...(diagram.shapes ?? [])].some(({ id }) => styleOf(diagram, id).fillColor !== undefined);
}

/** The paint of a box or a frame, from the style that the drawing keeps for its id. */
export function lookOfBox(diagram: Diagram, id: string, isDashed = false): Paint {
  return boxPaint(styleOf(diagram, id), isDashed);
}

/** The paint of an arrow, with the line and the text that the drawing writes on it. */
export function lookOfArrow(diagram: Diagram, id: string, over?: string) {
  const style = styleOf(diagram, id);
  return { paint: arrowPaint(style, over), lineWidth: style.lineWidth, textColor: style.textColor };
}

/** What can have a style: everything but the diagram itself. */
export type Styled = Exclude<Target, { kind: "diagram" }>;

export function restyling(target: Styled, style: StyleChange): Operation {
  return { op: "style", target, style };
}

const nothing = (fields: readonly StyleField[]) => Object.fromEntries(fields.map((field) => [field, null])) as StyleChange;

/** Back to how it is drawn without any choice of the author. */
export const DEFAULT_STYLE = nothing(STYLE_FIELDS);

/** A box or arrow whose style goes to others. */
export interface StyleSource {
  name: string;
  isArrow: boolean;
  style: Style;
}

export function styleSource(diagram: Diagram, { target, name }: Part): StyleSource {
  return { name, isArrow: isArrow(target), style: target.kind === "diagram" ? {} : styleOf(diagram, target.id) };
}

/**
 * Between a box and an arrow, only the line goes. A fill is of a box, and a text that can be read on it may be
 * impossible to read on an arrow.
 */
export function copyingStyle({ style, isArrow: isFromArrow }: StyleSource, target: Target): Operation {
  const fields = isFromArrow === isArrow(target) ? STYLE_FIELDS : (["lineColor", "lineType", "lineWidth"] as const);
  const own = Object.fromEntries(fields.flatMap((field) => (style[field] === undefined ? [] : [[field, style[field]]])));
  const change = { ...nothing(fields), ...own };
  for (const field of STYLE_FIELDS) if (whyNotFor(field, isArrow(target))) delete change[field];
  return restyling(target as Styled, change);
}

/** The diagram with the colors that are still being chosen, so that the drawing shows them before they are saved. */
export function previewing(diagram: Diagram, drafts: FieldDraft[]): Diagram {
  let previewed = diagram;
  for (const { target, field, shown } of drafts) {
    if (!isStyleField(field) || target.kind === "diagram") continue;
    const read = readStyleValue(field, shown);
    if (!read.ok) continue;
    previewed = withEntries(previewed, { [target.id]: { ...entryOf(previewed, target.id), [field]: read.value } });
  }
  return previewed;
}
