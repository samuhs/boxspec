import { findNodeAtLocation, ParseErrorCode, parseTree, type Node, type ParseError } from "jsonc-parser";
import type { z } from "zod";
import { checkConsistency } from "./consistency.js";
import { diagramSchema, elementBaseSchema, FORMAT_VERSION, isNotApplicable, type Diagram } from "./diagram.js";
import { formatPath, valueAt, type Finding, type Path } from "./path.js";

export interface Problem {
  line: number;
  column: number;
  /** Such as `elements[0].name`; empty for the whole file. */
  path: string;
  /** What is wrong and how to fix it. */
  message: string;
}

export type ParseResult = { ok: true; diagram: Diagram } | { ok: false; problems: Problem[] };

type Issue = z.core.$ZodIssue;

/** Reads the text of a diagram file, reporting every validation problem at once. */
export function parseDiagram(source: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return { ok: false, problems: [syntaxProblem(source)] };
  }

  const root = parseTree(source);
  const problemAt = (path: Path, message: string): Problem & { offset: number } => {
    const offset = offsetOf(root, path);
    return { ...position(source, offset), path: formatPath(path), message, offset };
  };

  coerceTableSources(value);

  const version = valueAt(value, ["formatVersion"]);
  if (version !== undefined && version !== FORMAT_VERSION) {
    const shown = JSON.stringify(version);
    const message = `Unknown format version ${shown}. This boxspec reads version ${FORMAT_VERSION}. Set it to ${FORMAT_VERSION} or use a boxspec that reads version ${shown}.`;
    return { ok: false, problems: [problemAt(["formatVersion"], message)] };
  }

  const result = diagramSchema.safeParse(value);
  const found = [...(result.error?.issues ?? []).flatMap((issue) => explain(issue, value)), ...checkConsistency(value)];
  if (result.success && found.length === 0) return { ok: true, diagram: result.data };

  const problems = found
    .map(({ path, message }) => problemAt(path, message))
    .sort((a, b) => a.offset - b.offset)
    .map(({ offset, ...problem }) => problem);
  return { ok: false, problems };
}

/** A table source written as a string since #109 is read as kind other, with that string as location. */
function coerceTableSources(root: unknown): void {
  if (typeof root !== "object" || root === null || !("elements" in root) || !Array.isArray(root.elements)) return;
  for (const element of root.elements) {
    if (typeof element !== "object" || element === null || !("type" in element) || element.type !== "table") continue;
    if ("source" in element && typeof element.source === "string") {
      element.source = { kind: "other", location: element.source };
    }
  }
}

const DUPLICATE_VERDICT = /already has a branch with verdict/;

/**
 * The canvas still draws a file whose only problem is a duplicated branch verdict, so the box and
 * the arrows can show the validation-error style. `validate` and `export` keep using `parseDiagram`.
 */
export function parseDiagramForCanvas(source: string): ParseResult {
  const parsed = parseDiagram(source);
  if (parsed.ok) return parsed;
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return parsed;
  }
  const result = diagramSchema.safeParse(value);
  if (result.success && parsed.problems.length > 0 && parsed.problems.every(({ message }) => DUPLICATE_VERDICT.test(message))) {
    return { ok: true, diagram: result.data };
  }
  return parsed;
}

function explain(issue: Issue, root: unknown): Finding[] {
  const { path } = issue;
  const value = valueAt(root, path);

  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => ({ path: [...path, key], message: issue.message }));
  }
  if (issue.code === "invalid_union" && issue.errors.length > 0) {
    // A field that accepts "not applicable". Explain only what the author tried to write.
    const [asValue = [], asNotApplicable = []] = issue.errors;
    const tried = isNotApplicable(value) ? asNotApplicable : asValue;
    return tried.flatMap((found) => explain({ ...found, path: [...path, ...found.path] }, root));
  }
  if (issue.code === "invalid_union") {
    // Without a known type the other rules do not run, so check here what every element needs.
    const elementPath = path.slice(0, -1);
    const base = elementBaseSchema.safeParse(valueAt(root, elementPath));
    const baseIssues = base.error?.issues ?? [];
    return [
      { path, message: issue.message },
      ...baseIssues.flatMap((found) => explain({ ...found, path: [...elementPath, ...found.path] }, root)),
    ];
  }
  if (value === undefined) {
    return [{ path, message: `Required field is missing. Add "${String(path.at(-1))}" as ${expected(issue)}.` }];
  }
  if (issue.code === "invalid_type") {
    const subject = path.length === 0 ? "The diagram" : "This";
    const wanted = expected(issue);
    return [{ path, message: `${subject} must be ${wanted}, but it is ${kindOf(value)}. Change it to ${wanted}.` }];
  }
  return [{ path, message: issue.message }];
}

const kinds: Record<string, string> = {
  string: "text",
  number: "a number",
  boolean: "true or false",
  array: "a list",
  object: "an object",
  record: "an object",
  null: "null",
};

function expected(issue: Issue): string {
  if (issue.code === "invalid_value") return issue.values.map(String).join(" or ");
  if (issue.code === "invalid_type") return kinds[issue.expected] ?? issue.expected;
  return "a value";
}

function kindOf(value: unknown): string {
  const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  return kinds[type] ?? type;
}

/** Where the value is or, when it is missing, the object that should have it. */
function offsetOf(root: Node | undefined, path: Path): number {
  if (!root) return 0;
  const node = findNodeAtLocation(root, path as (string | number)[]);
  if (node) return node.offset;
  return path.length === 0 ? root.offset : offsetOf(root, path.slice(0, -1));
}

function position(source: string, offset: number): { line: number; column: number } {
  const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

const syntaxMessages: Partial<Record<ParseErrorCode, string>> = {
  [ParseErrorCode.CommaExpected]: "a comma is missing. Add a comma before this position.",
  [ParseErrorCode.ColonExpected]: 'a ":" is missing. Add it between the field name and its value.',
  [ParseErrorCode.CloseBraceExpected]: 'a closing "}" is missing. Add it at this position.',
  [ParseErrorCode.CloseBracketExpected]: 'a closing "]" is missing. Add it at this position.',
  [ParseErrorCode.PropertyNameExpected]:
    "a field name in double quotes was expected. Add it, or remove the comma before this position.",
  [ParseErrorCode.ValueExpected]: "a value was expected. Add it, or remove the comma before this position.",
  [ParseErrorCode.InvalidCommentToken]: "comments are not allowed. Remove the comment.",
  [ParseErrorCode.EndOfFileExpected]: "there is extra content after the diagram. Remove it.",
  [ParseErrorCode.UnexpectedEndOfString]: "a text is not closed. Add the missing double quote.",
};

/** Only the first one: after a syntax error, the next ones are mostly its consequences. */
function syntaxProblem(source: string): Problem {
  const errors: ParseError[] = [];
  parseTree(source, errors, { disallowComments: true });
  const first = errors.toSorted((a, b) => a.offset - b.offset)[0];
  const reason = (first && syntaxMessages[first.error]) ?? "unexpected content. Fix the text at this position.";
  return { ...position(source, first?.offset ?? 0), path: "", message: `Invalid JSON: ${reason}` };
}
