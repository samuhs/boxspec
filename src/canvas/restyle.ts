import {
  isStyleField,
  readStyleValue,
  STYLE_FIELDS,
  styleOf,
  type Diagram,
  type Operation,
  type Style,
  type StyleChange,
  type StyleField,
  type Target,
} from "../core/index.js";
import { isArrow, type Part } from "./fields.js";
import type { FieldDraft } from "./session.js";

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
  if (isArrow(target)) delete change.fillColor;
  return restyling(target as Styled, change);
}

/** The diagram with the colors that are still being chosen, so that the drawing shows them before they are saved. */
export function previewing(diagram: Diagram, drafts: FieldDraft[]): Diagram {
  const layout = { ...diagram.layout };
  let hasAny = false;
  for (const { target, field, shown } of drafts) {
    if (!isStyleField(field) || target.kind === "diagram") continue;
    const read = readStyleValue(field, shown);
    if (!read.ok) continue;
    layout[target.id] = { ...(layout[target.id] as object | undefined), [field]: read.value };
    hasAny = true;
  }
  return hasAny ? { ...diagram, layout } : diagram;
}
