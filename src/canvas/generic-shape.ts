import type { GenericShape } from "../core/index.js";
import type { Point } from "./box.js";

type Form = GenericShape["shape"];

/** Of a letter in the font of the shapes, and of a line. */
const LETTER = 7.9;
const LINE = 18;

/** How many letters a line can have, and how much wider than high a text should be. */
const LINES: Record<Form, { min: number; max: number; spread: number }> = {
  rectangle: { min: 20, max: 48, spread: 5.5 },
  circle: { min: 10, max: 40, spread: 2.6 },
  diamond: { min: 12, max: 44, spread: 5 },
  triangle: { min: 10, max: 40, spread: 4 },
};

/** The size of a shape, and its text in lines that fit in it. */
export interface ShapeLayout {
  width: number;
  height: number;
  lines: string[];
  /** Whether the author broke the lines, such as in a piece of code. Then they all start at the same place. */
  isInLines: boolean;
  /** Where the first line starts, from the top of the shape. */
  textTop: number;
}

/** The decision criterion reuses the diamond, with its label and at most two lines of the rule. */
export function layoutOfCriterion(rule: string | undefined): ShapeLayout {
  const criterion = (rule ?? "").trim();
  const ruleLines = criterion ? wrap(criterion, LINES.diamond).slice(0, 2) : [];
  const lines = ["Decision criterion", ...ruleLines];
  const text = { width: Math.max(...lines.map(widthOf)) * LETTER, height: lines.length * LINE };
  return { lines, isInLines: true, ...sizeAround("diamond", text) };
}

const layouts = new WeakMap<object, ShapeLayout>();

/**
 * The shape grows with its text, so nothing is ever cut. The size comes from the text and not from
 * the screen, so that a diagram always opens the same way.
 */
export function layoutOf(shape: Pick<GenericShape, "shape" | "text">): ShapeLayout {
  const known = layouts.get(shape);
  if (known) return known;
  const lines = wrap(shape.text, LINES[shape.shape]);
  const text = { width: Math.max(...lines.map(widthOf)) * LETTER, height: lines.length * LINE };
  const layout = { lines, isInLines: /[\r\n]/.test(shape.text.trim()), ...sizeAround(shape.shape, text) };
  layouts.set(shape, layout);
  return layout;
}

function sizeAround(form: Form, text: { width: number; height: number }): Pick<ShapeLayout, "width" | "height" | "textTop"> {
  const centred = (width: number, height: number) => ({
    width: Math.ceil(width),
    height: Math.ceil(height),
    textTop: (Math.ceil(height) - text.height) / 2,
  });
  switch (form) {
    case "rectangle":
      return centred(Math.max(120, text.width + 28), Math.max(48, text.height + 24));
    case "circle": {
      const size = Math.max(84, Math.hypot(text.width, text.height) + 20);
      return centred(size, size);
    }
    case "diamond": {
      // Its sides pass by the corners of the text.
      const [width, height] = [text.width + 16, text.height + 8];
      const own = Math.max(72, 2 * height);
      return centred(Math.max(120, width / (1 - height / own)), own);
    }
    case "triangle": {
      // It is narrow at the top, so the text goes at the bottom.
      const below = 12;
      const height = Math.ceil(Math.max(96, 2 * (text.height + below)));
      const top = height - below - text.height;
      return { width: Math.ceil(Math.max(120, ((text.width + 14) * height) / top)), height, textTop: top };
    }
  }
}

/** Such as an accent with its letter, or a whole emoji. */
const letters = new Intl.Segmenter();
/** Those that take the place of two letters. */
const WIDE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3ffff}]/u;

function widthOf(text: string): number {
  if (/^[\x20-\x7e\u00a0-\u02ff]*$/.test(text)) return text.length;
  let width = 0;
  for (const { segment } of letters.segment(text)) width += WIDE.test(segment) ? 2 : 1;
  return width;
}

function wrap(text: string, { min, max, spread }: (typeof LINES)[Form]): string[] {
  const written = text.trimEnd().replaceAll("\t", "  ").split(/\r\n?|\n/).map((line) => line.trimEnd());
  const total = written.reduce((sum, line) => sum + widthOf(line), 0);
  // The words, or the lines that the author broke, stay whole if they fit.
  const longest = Math.max(...(written.length > 1 ? written : written[0]!.split(/\s+/)).map(widthOf));
  const limit = Math.min(max, Math.max(min, longest, Math.ceil(Math.sqrt(total * spread))));
  return written.flatMap((line) => wrapLine(line, limit));
}

function wrapLine(line: string, limit: number): string[] {
  const lines: string[] = [];
  let current = "";
  let width = 0;
  for (const word of line.match(/\s*\S+/g) ?? [""]) {
    const wordWidth = widthOf(word);
    if (width + wordWidth <= limit) {
      current += word;
      width += wordWidth;
      continue;
    }
    if (current.trim()) lines.push(current);
    current = "";
    width = 0;
    // One that is longer than a line goes on in the next ones.
    for (const { segment } of letters.segment(word.trimStart())) {
      const own = widthOf(segment);
      if (width + own > limit) {
        lines.push(current);
        current = "";
        width = 0;
      }
      current += segment;
      width += own;
    }
  }
  return [...lines, current];
}

/** A place in the outline where an arrow can end, and the way out of the shape there. */
export interface Port extends Point {
  side: "left" | "right" | "top" | "bottom";
}

/** The middle of each side, from the corner of the shape. In a triangle, the left and right ones are slanted. */
export function portsOf(form: Form, { width: w, height: h }: { width: number; height: number }): Port[] {
  const inset = form === "triangle" ? w / 4 : 0;
  return [
    { side: "bottom", x: w / 2, y: h },
    { side: "right", x: w - inset, y: h / 2 },
    { side: "left", x: inset, y: h / 2 },
    { side: "top", x: w / 2, y: 0 },
  ];
}
