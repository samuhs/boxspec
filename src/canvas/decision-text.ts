/**
 * An open decision comes as an entry of a Markdown list. A question with several lines
 * comes in a code fence, which only makes sense in Markdown.
 */
export function readDecision(markdown: string): { subject: string; question?: string } {
  const text = markdown.replace(/^- /, "");
  const fenced = /^(.*?):\n\n(`{3,})text\n([^]*)\n\2\n$/.exec(text);
  return fenced ? { subject: `${fenced[1]}:`, question: fenced[3]! } : { subject: text };
}
