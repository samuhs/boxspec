import type { Diagram } from "./diagram.js";
import {
  HEADER,
  joinBlocks,
  renderContract,
  renderDecisions,
  renderSection,
  renderSharedResource,
  systemSummary,
} from "./export.js";
import { belongsInIntegration, listOpenDecisions } from "./open-decisions.js";
import { isContract, isSharedResource, isSystem, resolveRelations } from "./resolved-diagram.js";
import { joinLines, renderText } from "./text.js";

export const INTEGRATION_FILE = "integration.md";

/** What to verify between the systems and shared resources that work together; undefined when none do. */
export function renderIntegration(diagram: Diagram): string | undefined {
  const relations = resolveRelations(diagram);
  const integrations = relations.filter(isContract);
  if (integrations.length === 0) return undefined;
  const linked = new Set(integrations.flatMap(({ from, to }) => [from.element, to.element]));
  const elements = diagram.elements.filter((element) => linked.has(element));
  const resources = elements.filter(isSharedResource);
  return joinBlocks([
    `# ${diagram.name}: integration\n${HEADER}`,
    joinLines(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    renderSection("Systems", elements.filter(isSystem).map((system) => systemSummary(system, diagram))),
    renderSection(
      "Shared resources",
      resources.map((resource) => renderSharedResource(resource, diagram, relations)),
    ),
    renderSection(
      "Integrations",
      integrations.map((relation) =>
        renderContract(relation, relations, renderScenarios(relation.details.scenarios)),
      ),
    ),
    renderDecisions(listOpenDecisions(diagram).filter(belongsInIntegration)),
  ]);
}

function renderScenarios(scenarios: string[] = []): string[] {
  return scenarios.length ? ["- Scenarios:", ...scenarios.map((scenario) => `  - ${scenario}`)] : [];
}
