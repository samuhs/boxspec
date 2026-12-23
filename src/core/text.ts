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
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `- ${label}:\n\n${fence}text\n${text}\n${fence}\n`;
}
