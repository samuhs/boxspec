import type { Diagram } from "./diagram.js";
import { HEADER, joinBlocks, renderContract, renderDecisions, renderSection, renderSharedResource, systemSummary } from "./export.js";
import { listOpenDecisions } from "./open-decisions.js";
import { isContract, isSystem, resolveRelations } from "./resolved-diagram.js";
import { joinLines, renderText } from "./text.js";

export const INTEGRATION_FILE = "integration.md";

/** What to verify between the systems and shared resources that work together; undefined when none do. */
export function renderIntegration(diagram: Diagram): string | undefined {
  const relations = resolveRelations(diagram);
  const integrations = relations.filter(isContract);
  if (integrations.length === 0) return undefined;
  const linked = new Set(integrations.flatMap(({ from, to }) => [from.element, to.element]));
  const elements = diagram.elements.filter((element) => linked.has(element));
  const resources = elements.filter((element) => !isSystem(element));
  return joinBlocks([
    `# ${diagram.name}: integration\n${HEADER}`,
    joinLines(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    renderSection("Systems", elements.filter(isSystem).map(systemSummary)),
    renderSection(
      "Shared resources",
      resources.map((resource) => renderSharedResource(resource, diagram.elements, relations)),
    ),
    renderSection(
      "Integrations",
      integrations.map((relation) =>
        renderContract(relation, relations, renderScenarios(relation.details.scenarios)),
      ),
    ),
    // One that involves several of them is about an integration; a single system's file is enough for the others.
    renderDecisions(listOpenDecisions(diagram).filter(({ involved }) => involved.size > 1)),
  ]);
}

function renderScenarios(scenarios: string[] = []): string[] {
  return scenarios.length ? ["- Scenarios:", ...scenarios.map((scenario) => `  - ${scenario}`)] : [];
}
