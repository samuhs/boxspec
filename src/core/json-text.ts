import { applyEdits, parseTree, type Edit, type Node } from "jsonc-parser";

/**
 * Changes a JSON text so that it has `value`, and touches only what is different. `modify` of
 * jsonc-parser is not enough: it also formats again the lines beside each change.
 */
export function rewriteJson(source: string, value: unknown): string {
  const changed = applyEdits(source, editsOf(source, value));
  // A mistake here could damage what the author wrote, so the result is read again.
  if (editsOf(changed, value).length > 0) throw new Error("The change could not be written in the file.");
  return changed;
}

function editsOf(source: string, value: unknown): Edit[] {
  return editsAt({ source, style: styleOf(source) }, parseTree(source)!, value);
}

interface Text {
  source: string;
  style: Style;
}

function editsAt(text: Text, node: Node, value: unknown): Edit[] {
  const current: unknown = JSON.parse(textOf(text, node));
  if (JSON.stringify(current) === JSON.stringify(value)) return [];
  let edits: Edit[] | undefined;
  if (isObject(current) && isObject(value)) edits = objectEdits(text, node, value);
  if (Array.isArray(current) && Array.isArray(value)) edits = listEdits(text, node, value);
  return edits ?? [replace(node, render(value, text.style, indentationAt(text.source, node.offset)))];
}

/** Undefined when it is simpler to write the whole object again. */
function objectEdits(text: Text, node: Node, value: Record<string, unknown>): Edit[] | undefined {
  const properties = node.children!;
  const keyOf = (property: Node): string => property.children![0]!.value;
  const added = Object.keys(value).filter((key) => !properties.some((property) => keyOf(property) === key));
  const removed = properties.filter((property) => !Object.hasOwn(value, keyOf(property)));
  if (removed.length === properties.length || (removed.length > 0 && added.length > 0)) return undefined;
  return [
    ...removals(node, removed),
    ...Object.entries(value).flatMap(([key, wanted]) => {
      // With a repeated key, the last one is the one that counts.
      const property = properties.findLast((other) => keyOf(other) === key);
      return property ? editsAt(text, property.children![1]!, wanted) : [];
    }),
    ...insertions(text, node, added.map((key) => ({ key, value: value[key] }))),
  ];
}

/** Undefined when it is simpler to write the whole list again. */
function listEdits(text: Text, node: Node, value: unknown[]): Edit[] | undefined {
  const entries = node.children!;
  if (entries.length === 0 || value.length === 0) return undefined;
  if (value.length >= entries.length) {
    const kept = entries.flatMap((entry, index) => editsAt(text, entry, value[index]));
    return [...kept, ...insertions(text, node, value.slice(entries.length).map((entry) => ({ value: entry })))];
  }
  let next = 0;
  const removed = entries.filter((entry) => {
    const isKept = next < value.length && isSameEntry(JSON.parse(textOf(text, entry)), value[next]);
    if (isKept) next++;
    return !isKept;
  });
  if (next < value.length) return undefined;
  const kept = entries.filter((entry) => !removed.includes(entry));
  return [...removals(node, removed), ...kept.flatMap((entry, index) => editsAt(text, entry, value[index]))];
}

/** What has an id is the same entry even with other values. */
function isSameEntry(a: unknown, b: unknown): boolean {
  if (isObject(a) && isObject(b) && a.id !== undefined) return a.id === b.id;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Takes entries out with their commas. At least one entry stays. */
function removals(node: Node, removed: Node[]): Edit[] {
  const entries = node.children!;
  const lastKept = entries.findLastIndex((entry) => !removed.includes(entry));
  const edits = removed
    .map((entry) => entries.indexOf(entry))
    .filter((index) => index < lastKept)
    .map((index) => cut(entries[index]!.offset, entries[index + 1]!.offset));
  if (lastKept < entries.length - 1) edits.push(cut(endOf(entries[lastKept]!), endOf(entries.at(-1)!)));
  return edits;
}

function cut(start: number, end: number): Edit {
  return { offset: start, length: end - start, content: "" };
}

function endOf({ offset, length }: Node): number {
  return offset + length;
}

/** Puts entries after the last one, laid out as that one is. */
function insertions({ source, style }: Text, node: Node, added: { key?: string; value: unknown }[]): Edit[] {
  if (added.length === 0) return [];
  const last = node.children!.at(-1)!;
  const space = /[ \t\r\n]*$/.exec(source.slice(node.offset + 1, last.offset))![0];
  const isInLine = !/[\r\n]/.test(space);
  const before = space || (style.isMinified ? "" : " ");
  const content = added
    .map(({ key, value }) => {
      const name = key === undefined ? "" : `${JSON.stringify(key)}${style.colon}`;
      const inside: Style = isInLine ? { ...style, unit: undefined } : style;
      return `,${before}${name}${render(value, inside, indentationIn(space))}`;
    })
    .join("");
  return [{ offset: endOf(last), length: 0, content }];
}

function replace(node: Node, content: string): Edit {
  return { offset: node.offset, length: node.length, content };
}

function textOf({ source }: Text, { offset, length }: Node): string {
  return source.slice(offset, offset + length);
}

/** How the author, or their editor, lays out the file. */
interface Style {
  eol: string;
  /** One level of indentation; undefined when everything goes in one line. */
  unit: string | undefined;
  colon: string;
  isMinified: boolean;
  /** Whether some lists or objects are in a single line, even in a file with many. */
  hasShortOnes: boolean;
}

function styleOf(source: string): Style {
  const eol = /\r\n|\n|\r/.exec(source)?.[0];
  const isMinified = !/":\s/.test(source);
  return {
    eol: eol ?? "\n",
    unit: /^\s*\{[ \t]*[\r\n]+([ \t]*)/.exec(source)?.[1],
    colon: isMinified ? ":" : ": ",
    isMinified,
    hasShortOnes: /[[{][ \t]*"/.test(source),
  };
}

/** What a list or object can have and still go in a single line. */
const SHORT = 100;

function render(value: unknown, style: Style, indentation: string): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const isList = Array.isArray(value);
  const [open, close] = isList ? "[]" : "{}";
  const entries: [string, unknown][] = Object.entries(value);
  if (entries.length === 0) return `${open}${close}`;
  const write = (inner: string, inside: Style) =>
    entries.map(([key, entry]) => {
      const name = isList ? "" : `${JSON.stringify(key)}${style.colon}`;
      return `${name}${render(entry, inside, inner)}`;
    });

  const inLine = () => {
    const space = isList || style.isMinified ? "" : " ";
    const separator = style.isMinified ? "," : ", ";
    return `${open}${space}${write("", { ...style, unit: undefined }).join(separator)}${space}${close}`;
  };
  if (style.unit === undefined) return inLine();
  const isFlat = entries.every(([, entry]) => typeof entry !== "object" || entry === null);
  if (style.hasShortOnes && isFlat && inLine().length <= SHORT) return inLine();
  const inner = indentation + style.unit;
  const lines = write(inner, style).join(`,${style.eol}${inner}`);
  return `${open}${style.eol}${inner}${lines}${style.eol}${indentation}${close}`;
}

function indentationAt(source: string, offset: number): string {
  return /^[ \t]*/.exec(source.slice(0, offset).split(/[\r\n]/).at(-1)!)![0];
}

function indentationIn(space: string): string {
  return space.split(/[\r\n]/).at(-1)!;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
