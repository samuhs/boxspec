import { diagramKindOf, type Diagram } from "./diagram.js";
import { listOpenDecisions, renderOpenDecisions } from "./open-decisions.js";
import { joinLines } from "./text.js";

export const TO_DOC_FILE = "to-doc.md";
export const EXPERIMENT_PIPELINE_FILE = "experiment-pipeline.md";

/**
 * Temporary export of an experiment drawing, until the to-doc and experiment-pipeline
 * mapping lands. Architecture export is left unchanged.
 */
export function exportExperiment(diagram: Diagram): { path: string; content: string }[] {
  if (diagramKindOf(diagram) !== "experiment") return [];
  const decisions = listOpenDecisions(diagram);
  const boxes = diagram.elements.map((element) => `- ${element.type}: ${element.name}`);
  const open = decisions.length ? ["", "## Open decisions", renderOpenDecisions(decisions)] : [];
  const body = joinLines([`# ${diagram.name}`, ...boxes, ...open]);
  return [
    { path: TO_DOC_FILE, content: `${body}\n` },
    { path: EXPERIMENT_PIPELINE_FILE, content: `${body}\n` },
  ];
}
