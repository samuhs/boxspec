/** Drops the blank line a code fence leaves at the end of a block. */
export function joinLines(lines: string[]): string {
  return lines.join("\n").replace(/\n$/, "");
}

/**
 * The author's text, unchanged. Several lines go in a code fence: without it,
 * a line such as "## Build" would become part of the export's structure.
 */
export function renderText(label: string, text: string): string {
  if (!/[\r\n]/.test(text)) return `- ${label}: ${text}`;
  const fence = fenceFor(text);
  return `- ${label}:\n\n${fence}text\n${text}\n${fence}\n`;
}

/** The lines of a code fence with the author's text, for a place where each one is indented. */
export function fenced(text: string): string[] {
  const fence = fenceFor(text);
  return [`${fence}text`, ...text.split(/\r\n?|\n/), fence];
}

/** Longer than any other in the text, so that nothing in it ends the fence. */
function fenceFor(text: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(Math.max(3, longestRun + 1));
}

/** The most of a text that a sentence can have. */
const MAX_SHORT = 60;

/** The start of the author's text in one line, to say which one it is. */
export function shorten(text: string): string {
  const [first = "", ...others] = text.trim().split(/[\r\n]+/);
  const letters = [...first.trim().replace(/\s+/g, " ")]; // Whole ones, such as an emoji.
  const isCut = letters.length > MAX_SHORT;
  return `${letters.slice(0, MAX_SHORT).join("").trimEnd()}${isCut || others.length > 0 ? "…" : ""}`;
}
