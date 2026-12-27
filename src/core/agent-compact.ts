import {
  diagramKindOf,
  isEmpty,
  isNotApplicable,
  valueOf,
  type Annotations,
  type Diagram,
  type Endpoint,
  type Field,
  type Requirement,
  type SharedResource,
  type Status,
  type System,
} from "./diagram.js";
import { exportExperiment } from "./experiment-export.js";
import { formatTableSource, joinBlocks, renderSection, type ExportFile } from "./export.js";
import { Logic } from "./logic.js";
import { listOpenDecisions, renderOpenDecisions } from "./open-decisions.js";
import { DEFAULT_PROTOCOL, hasDifferentProtocols, protocolConflicts } from "./protocol.js";
import { isSameRequirement } from "./requirement-name.js";
import {
  elementStatus,
  endName,
  isContract,
  isDirectlyUsed,
  isSharedResource,
  isSystem,
  nameOfId,
  itemStatus,
  partAt,
  projectName,
  relationTitle,
  resolveRelations,
  type End,
  type Item,
  type ResolvedRelation,
} from "./resolved-diagram.js";
import { fenced, joinLines, renderText } from "./text.js";

/** Single-file compact export for agents. */
export const AGENT_COMPACT_FILE = "agent-compact.md";

export const AGENT_COMPACT_HEADER =
  '> Everything below is decided. For Open decisions, follow the policy at the end.';

/** Fixed for every project. Agents assume, record, and do not stop to ask. */
export const OPEN_DECISIONS_POLICY =
  "> Policy: se não houver resposta, assuma a opção mais simples compatível com o desenho e registre a suposição.";

const UNDECIDED = 'see "Open decisions"';

/** One Markdown file, or nothing when the diagram is empty. */
export function exportAgentCompact(diagram: Diagram): ExportFile[] {
  if (diagramKindOf(diagram) === "experiment") return exportExperiment(diagram);
  if (isEmpty(diagram)) return [];
  return [{ path: AGENT_COMPACT_FILE, content: renderAgentCompact(diagram) }];
}

export function renderAgentCompact(diagram: Diagram): string {
  const relations = resolveRelations(diagram);
  const decisions = listOpenDecisions(diagram);
  const logic = new Logic(diagram);
  const contracts = relations.filter(isContract);
  const systems = diagram.elements.filter(isSystem);
  const resources = diagram.elements.filter(isSharedResource);
  const notes = logic.elsewhere();
  const facts = [
    ...(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    ...renderAnnotations(diagram),
  ];
  return joinBlocks([
    `# ${diagram.name}\n${AGENT_COMPACT_HEADER}`,
    joinLines(facts),
    systems.length
      ? `## Systems\n\n${systems.map((system) => renderSystem(system, diagram, relations, logic)).join("\n\n")}`
      : "",
    renderSection(
      "Shared resources",
      resources.map((resource) => renderSharedResource(resource, diagram, relations, logic)),
    ),
    contracts.length
      ? joinLines(["## Integrations", ...contracts.map((relation) => renderIntegration(relation, relations))])
      : "",
    joinLines(notes.length ? ["## Drawing notes", ...notes] : []),
    renderCompactDecisions(decisions),
  ]);
}

function renderCompactDecisions(decisions: ReturnType<typeof listOpenDecisions>): string {
  if (decisions.length === 0) return "";
  return joinLines(["## Open decisions", OPEN_DECISIONS_POLICY, "", renderOpenDecisions(decisions)]);
}

function renderSystem(system: System, diagram: Diagram, relations: ResolvedRelation[], logic: Logic): string {
  const work = (status: Status) =>
    (system.items ?? [])
      .filter((item) => itemStatus(item, system) === status)
      .map((item) => renderItem(item, system, relations, logic));
  return joinLines([
    `### ${system.name}`,
    systemFacts(system, diagram),
    ...systemRequirements(system),
    ...renderRelations(relations.filter(({ from }) => from.element === system && !from.item), relations),
    ...renderAnnotations(system).map((line) => line.replace(/^- /, "")),
    ...logic.drawingNotes(system.id),
    ...(logic.compactOf(system.id) ? [`Logic: ${logic.compactOf(system.id)}`] : []),
    ...statusBlock("Build", work("build")),
    ...statusBlock("Change", work("change")),
    ...statusBlock("Do not modify", work("existing")),
  ]);
}

function statusBlock(title: string, entries: string[]): string[] {
  return entries.length ? ["", `#### ${title}`, ...entries] : [];
}

function systemFacts(system: System, diagram: Diagram): string {
  const facts = statusAndProject(system, diagram);
  if (system.kind) facts.push(`Kind: ${system.kind}`);
  const stack = valueOf(system.stack);
  if (stack) facts.push(`Stack: ${stack}`);
  if (system.repository) facts.push(`Repo: ${system.repository}`);
  return joinLines([facts.join(" | "), ...notApplicableFields({ stack: system.stack })]);
}

function systemRequirements(system: System): string[] {
  return renderRequirements(system.requirements);
}

function statusAndProject(element: System | SharedResource, diagram: Diagram): string[] {
  const project = projectName(diagram, element);
  return [`Status: ${elementStatus(element)}`, ...(project === undefined ? [] : [`Project: ${project}`])];
}

function renderSharedResource(
  resource: SharedResource,
  diagram: Diagram,
  relations: ResolvedRelation[],
  logic: Logic,
): string {
  const ownerName =
    resource.type === "table"
      ? nameOfId(diagram, resource.owner)
      : diagram.elements.find(({ id }) => id === resource.owner)?.name;
  const facts = [...statusAndProject(resource, diagram), ...(ownerName ? [`Owner: ${ownerName}`] : [])];
  return joinLines([
    `### ${resource.name}`,
    facts.join(" | "),
    ...notApplicableFields({ owner: resource.owner }),
    renderItem(resource, undefined, relations, logic).replace(/^- /, ""),
  ]);
}

function renderItem(item: Item | SharedResource, system: System | undefined, relations: ResolvedRelation[], logic: Logic): string {
  const outgoing = relations.filter(({ from }) => partAt(from) === item);
  const head = [`**${item.name}**`, ...itemHead(item, relations, outgoing)];
  const details = [
    ...itemBody(item, system),
    ...renderAnnotations(item).map(asBullet),
    ...logic.drawingNotes(item.id).map(asBullet),
    ...(logic.compactOf(item.id) ? [`  - Logic: ${logic.compactOf(item.id)}`] : []),
    ...endpointExtras(item, system, logic),
  ];
  return joinLines([`- ${head.join(" | ")}`, ...details]);
}

function itemHead(item: Item | SharedResource, relations: ResolvedRelation[], outgoing: ResolvedRelation[]): string[] {
  const bits: string[] = [];
  if (item.type === "endpoint") {
    const undecided = protocolConflicts(item, relations).length > 0;
    bits.push(`Protocol: ${undecided ? UNDECIDED : (item.protocol ?? DEFAULT_PROTOCOL)}`);
    const auth = valueOf(item.authentication);
    if (auth) bits.push(`Auth: ${auth}`);
    const requirements = renderRequirements(item.requirements)[0];
    if (requirements) bits.push(requirements);
    if (item.serving) bits.push(`Serving: ${item.serving}`);
    const sla = valueOf(item.sla);
    if (sla) bits.push(`SLA: ${sla}`);
    const fallback = valueOf(item.fallback);
    if (fallback) bits.push(`Fallback: ${fallback}`);
  }
  if (item.type === "component") {
    if (item.kind) bits.push(`Kind: ${item.kind}`);
    if (item.responsibility) bits.push(`Responsibility: ${item.responsibility}`);
  }
  if (item.type === "tool") {
    bits.push("Type: tool");
    const text = valueOf(item.description);
    if (text) bits.push(`Description: ${text}`);
  }
  if (item.type === "model") {
    bits.push("Type: model");
    if (item.task) bits.push(`Task: ${item.task}`);
    if (item.modelType) bits.push(`Model type: ${item.modelType}`);
    if (item.version) bits.push(`Version: ${item.version}`);
    const latency = valueOf(item.latency);
    if (latency) bits.push(`Latency: ${latency}`);
    const cost = valueOf(item.targetCost);
    if (cost) bits.push(`Target cost: ${cost}`);
    bits.push(...notApplicableFields({ latency: item.latency, "target cost": item.targetCost }));
  }
  if (item.type === "training") {
    bits.push("Type: training");
    if (item.trigger) bits.push(`Trigger: ${item.trigger}`);
    if (item.inputData) bits.push(`Input data: ${item.inputData}`);
    if (item.outputArtifact) bits.push(`Output artifact: ${item.outputArtifact}`);
  }
  if (item.type === "evaluation") {
    bits.push("Type: evaluation");
    if (item.metric) bits.push(`Metric: ${item.metric}`);
    if (item.promotionThreshold) bits.push(`Promotion threshold: ${item.promotionThreshold}`);
    if (item.evaluationSet) bits.push(`Evaluation set: ${item.evaluationSet}`);
  }
  if (item.type === "monitoring") {
    bits.push("Type: monitoring");
    if (item.measures) bits.push(`Measures: ${item.measures}`);
    if (item.threshold) bits.push(`Threshold: ${item.threshold}`);
    if (item.action) bits.push(`Action: ${item.action}`);
  }
  if (item.type === "llm") {
    bits.push("Type: llm");
    if (item.model) bits.push(`Model: ${item.model}`);
    const parameters = valueOf(item.parameters);
    if (parameters) bits.push(`Parameters: ${parameters}`);
    bits.push(...notApplicableFields({ parameters: item.parameters }));
  }
  if (item.type === "prompt") {
    bits.push("Type: prompt");
    if (item.version) bits.push(`Version: ${item.version}`);
  }
  if (item.type === "database" || item.type === "queue") {
    bits.push(`Type: ${item.type}`);
    const technology = valueOf(item.technology);
    if (technology) bits.push(`Technology: ${technology}`);
    if (item.type === "database" && item.entities?.length) bits.push(`Entities: ${item.entities.join("; ")}`);
  }
  if (item.type === "dataset") {
    bits.push("Type: dataset");
    const frequency = valueOf(item.updateFrequency);
    if (frequency) bits.push(`Update frequency: ${frequency}`);
    if (item.pii !== undefined) bits.push(`PII: ${item.pii ? "yes" : "no"}`);
    bits.push(...notApplicableFields({ "update frequency": item.updateFrequency }));
  }
  if (item.type === "modelRegistry") {
    bits.push("Type: modelRegistry");
    if (item.stages?.length) bits.push(`Stages: ${item.stages.join("; ")}`);
    if (item.promotionRule) bits.push(`Promotion rule: ${item.promotionRule}`);
  }
  if (item.type === "vectorStore") {
    bits.push("Type: vectorStore");
    if (item.embedding) bits.push(`Embedding: ${item.embedding}`);
    if (item.chunking) bits.push(`Chunking: ${item.chunking}`);
    if (item.topK) bits.push(`Top k: ${item.topK}`);
  }
  if (item.type === "table") {
    bits.push("Type: table");
    const source = formatTableSource(item.source);
    if (source) bits.push(`Source: ${source}`);
  }
  const relationText = compactRelations(outgoing, relations);
  if (relationText) bits.push(`Relations: ${relationText}`);
  const users = usersOf(item, relations);
  if (users.length) bits.push(`Used by: ${users.join("; ")}`);
  if (item.type === "endpoint") {
    const missing = notApplicableFields({
      input: item.input,
      "error responses": item.errors,
      authentication: item.authentication,
      sla: item.sla,
      fallback: item.fallback,
    });
    bits.push(...missing);
  }
  return bits;
}

function itemBody(item: Item | SharedResource, _system?: System): string[] {
  switch (item.type) {
    case "endpoint":
      return endpointBody(item);
    case "tool":
      return [
        ...compactFields("Input", valueOf(item.input)),
        ...compactFields("Output", valueOf(item.output)),
        ...notApplicableFields({ description: item.description, input: item.input, output: item.output }).map(asBullet),
      ];
    case "model":
      return [...compactFields("Input", item.input), ...compactFields("Output", item.output)];
    case "llm":
    case "training":
    case "evaluation":
    case "monitoring":
      return [];
    case "prompt":
      if (!item.text) return [];
      if (!/[\r\n]/.test(item.text)) return [`  - Prompt: ${item.text}`];
      return ["  - Prompt:", ...fenced(item.text).map((line) => `    ${line}`)];
    case "database":
      return notApplicableFields({ technology: item.technology }).map(asBullet);
    case "queue":
      return [
        ...(item.topics ?? []).flatMap(({ name, fields }) => {
          const label = `Topic "${name}"`;
          return fields?.length ? compactFields(label, fields) : [`  - ${label}`];
        }),
        ...notApplicableFields({ technology: item.technology }).map(asBullet),
      ];
    case "component":
      return [];
    case "dataset":
      return [
        ...compactFields("Schema", item.schema),
        ...notApplicableFields({ "update frequency": item.updateFrequency }).map(asBullet),
      ];
    case "modelRegistry":
    case "vectorStore":
      return [];
    case "table":
      return compactColumns(item.columns);
  }
}

function compactColumns(columns: { name: string; type?: string; key?: string }[] = []): string[] {
  if (columns.length === 0) return [];
  return [
    `  - Columns: ${columns
      .map(({ name, type, key }) => {
        const details = [type, key].filter(Boolean);
        return details.length ? `${name} (${details.join(", ")})` : name;
      })
      .join("; ")}`,
  ];
}

function endpointBody(endpoint: Endpoint): string[] {
  const codes = valueOf(endpoint.errors) ?? [];
  return [
    ...compactFields("Input", valueOf(endpoint.input)),
    ...compactFields("Output", valueOf(endpoint.output)),
    ...(codes.length ? [`  - Errors: ${codes.map(compactError).join("; ")}`] : []),
    ...notApplicableFields({ output: endpoint.output }).map((line) => `  - ${line}`),
  ];
}

function endpointExtras(item: Item | SharedResource, system: System | undefined, logic: Logic): string[] {
  if (item.type !== "endpoint") return [];
  const example = renderExample(item);
  const scenarios = endpointScenarios(item, logic);
  return [
    ...(example ? [`  - Example: ${example}`] : []),
    ...(scenarios.length === 1
      ? [`  - Scenario: ${scenarios[0]}`]
      : scenarios.length > 1
        ? ["  - Scenarios:", ...scenarios.map((scenario) => `    - ${scenario}`)]
        : []),
  ];
}

function compactError(error: string): string {
  const match = /^(\d{3})\s*:\s*(.*)$/.exec(error);
  return match ? `${match[1]} (${match[2]})` : error;
}

function compactFields(label: string, fields: Field[] = []): string[] {
  if (fields.length === 0) return [];
  return [`  - ${label}: ${fields.map(compactField).join("; ")}`];
}

function compactField({ name, type, required, note }: Field): string {
  const details = [];
  if (type) details.push(type);
  if (required !== undefined) details.push(required ? "required" : "optional");
  if (!note) return details.length ? `${name} (${details.join(", ")})` : name;
  if (details.length === 0) return `${name}: ${note}`;
  const listed = firstListedValue(note);
  return listed ? `${name} (${details.join(", ")}: ${note})` : `${name} (${details.join(", ")}, ${note})`;
}

function renderExample(endpoint: Endpoint): string | undefined {
  const input = valueOf(endpoint.input) ?? [];
  const output = valueOf(endpoint.output) ?? [];
  if (input.length === 0 && output.length === 0 && !isNotApplicable(endpoint.input) && !isNotApplicable(endpoint.output)) {
    return undefined;
  }
  const values = Object.fromEntries(input.map((field) => [field.name, exampleValue(field, endpoint)]));
  const path = fillPath(endpoint.name, values);
  const request = input.length && !pathUsedAll(endpoint.name, input) ? ` \`${JSON.stringify(values)}\`` : "";
  const response =
    output.length === 0
      ? ""
      : ` -> \`${JSON.stringify(Object.fromEntries(output.map((field) => [field.name, exampleValue(field, endpoint)])))}\``;
  return `\`${path}\`${request}${response}`;
}

function pathUsedAll(name: string, input: Field[]): boolean {
  return input.every((field) => name.includes(`{${field.name}}`));
}

function fillPath(name: string, values: Record<string, unknown>): string {
  return name.replace(/\{([^}]+)\}/g, (_, field: string) => String(values[field] ?? field));
}

/** Placeholder from the field type, or the first value listed in the note. */
export function exampleValue(field: Field, endpoint?: Endpoint): string | number | boolean {
  const listed = firstListedValue(field.note);
  if (listed !== undefined) return listed;
  const type = (field.type ?? "string").toLowerCase();
  if (type === "integer" || type === "int" || type === "number" || type === "float") return 1;
  if (type === "boolean" || type === "bool") return true;
  if (endpoint && isHealth(endpoint) && field.name === "status") return "ok";
  if (field.name === "sku") return "abc";
  if (field.name === "coupon") return "promo";
  if (field.name === "order_id" || field.name.endsWith("_id")) return field.name === "order_id" ? "ord-1" : `${field.name.replace(/_id$/, "")}-1`;
  return "abc";
}

function firstListedValue(note: string | undefined): string | undefined {
  if (!note) return undefined;
  const parts = note.split(/\s*,\s*|\s+ou\s+|\s+or\s+/i).map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 ? parts[0] : undefined;
}

function isHealth(endpoint: Endpoint): boolean {
  return /(?:^|\s)\/health\/?$/.test(endpoint.name);
}

function endpointScenarios(endpoint: Endpoint, logic: Logic): string[] {
  const scenarios: string[] = [];
  const auth = valueOf(endpoint.authentication);
  const input = valueOf(endpoint.input) ?? [];
  const output = valueOf(endpoint.output) ?? [];
  const errors = valueOf(endpoint.errors) ?? [];
  const notes = input.flatMap((field) => (field.note ? [`${field.name} ${field.note}`] : []));
  const logicText = logic.compactOf(endpoint.id);
  const given = [...(auth ? [`auth ${auth}`] : []), ...successGiven(logicText)];
  if (given.length > 0 || notes.length > 0) {
    const when = [`${endpoint.name}`, ...notes];
    scenarios.push(`Given ${given.join(" e ") || endpoint.name}, When ${when.join(" com ")}, Then ${successThen(output)}`);
  }
  for (const error of errors) {
    const match = /^(\d{3})\s*:\s*(.*)$/.exec(error);
    const given = match ? match[2]! : error;
    const then = match ? match[1]! : error;
    scenarios.push(`Given ${given}, When ${endpoint.name}, Then ${then}`);
  }
  return scenarios;
}

function successGiven(logicText: string | undefined): string[] {
  if (!logicText) return [];
  const mark = logicText.lastIndexOf("?");
  if (mark < 0) return [];
  const question = `${logicText.slice(0, mark).replace(/^.*(?:->\s*|\d+\.\s*)/, "").trim()}?`;
  const label = logicText.slice(mark + 1).trim().split(":")[0]?.trim();
  return label ? [`${question} ${label}`] : [question];
}

function successThen(output: Field[]): string {
  if (output.length === 0) return "sucesso";
  return output
    .map((field) => {
      const listed = field.note && firstListedValue(field.note) ? field.note : undefined;
      if (listed) return `${field.name} em {${field.note!.replace(/\s+ou\s+/gi, ", ")}}`;
      return field.note ? `${field.name} (${field.note})` : field.name;
    })
    .join(" e ");
}

function renderIntegration(relation: ResolvedRelation, relations: ResolvedRelation[]): string {
  const { protocol, endpoint, sync, timeout, onFailure } = relation.details;
  const target = partAt(relation.to);
  const ownProtocol = target?.type === "endpoint" ? (target.protocol ?? DEFAULT_PROTOCOL) : undefined;
  const isUndecided = protocol ? hasDifferentProtocols(relation) : protocolConflicts(target, relations).length > 0;
  const usedProtocol = isUndecided ? UNDECIDED : valueOf(protocol ?? ownProtocol);
  const inherited = target ? [] : requirementsFor(relation.to);
  const bits = [
    `**${relationTitle(relation)}**`,
    ...(usedProtocol ? [`Protocol: ${usedProtocol}`] : []),
    ...(sync === undefined ? [] : [`Mode: ${sync ? "sync" : "async"}`]),
    ...(timeout ? [`Timeout: ${timeout}`] : []),
    ...(valueOf(onFailure) ? [`On failure: ${valueOf(onFailure)}`] : []),
    ...(inherited.length
      ? [`Requirements: ${inherited.map(({ name, value }) => `${name} ${value}`).join("; ")}`]
      : []),
    ...renderAnnotations(relation.details).map((line) => line.replace(/^- /, "")),
  ];
  const owner = contractOwner(relation);
  if (owner) bits.push(`Contract: see \`${owner}\` above (do not duplicate)`);
  const scenarios = relation.details.scenarios ?? [];
  return joinLines([
    `- ${bits.join(" | ")}`,
    ...notApplicableFields({ protocol, "destination endpoint": endpoint, "failure behavior": onFailure }).map(asBullet),
    ...(scenarios.length ? ["  - Scenarios:", ...scenarios.map((scenario) => `    - ${scenario}`)] : []),
  ]);
}

/** The node that already holds the contract, resolved by id through `relation.to`. */
function contractOwner(relation: ResolvedRelation): string | undefined {
  const target = partAt(relation.to);
  if (!target) return undefined;
  if (target.type === "endpoint" || target.type === "tool" || isDirectlyUsed(target)) {
    return endName(relation.to);
  }
  return undefined;
}

function renderRelations(relations: ResolvedRelation[], all: ResolvedRelation[]): string[] {
  if (relations.length === 0) return [];
  return [`Relations: ${compactRelations(relations, all)}`];
}

function compactRelations(relations: ResolvedRelation[], all: ResolvedRelation[]): string {
  return relations
    .map((relation) => {
      const name = isContract(relation) ? endName(relation.to) : localName(relation.to);
      const facts = isContract(relation) ? [] : relationDetails(relation);
      return facts.length ? `${name} (${facts.join(", ")})` : name;
    })
    .join("; ");
}

function localName({ element, item }: End): string {
  return (item ?? element).name;
}

function relationDetails(relation: ResolvedRelation): string[] {
  const { protocol: declared, endpoint, sync, timeout, onFailure: failure } = relation.details;
  const protocol = valueOf(declared);
  const onFailure = valueOf(failure);
  return [
    ...(protocol ? [hasDifferentProtocols(relation) ? `protocol: ${UNDECIDED}` : protocol] : []),
    ...(sync === undefined ? [] : [sync ? "sync" : "async"]),
    ...(timeout ? [`timeout ${timeout}`] : []),
    ...(onFailure ? [`on failure: ${onFailure}`] : []),
    ...notApplicableFields({ protocol: declared, "destination endpoint": endpoint, "failure behavior": failure }, "not applicable"),
  ];
}

function usersOf(item: Item | SharedResource | import("./diagram.js").ExperimentBox, relations: ResolvedRelation[]): string[] {
  if (item.type !== "tool" && !isDirectlyUsed(item)) return [];
  return [
    ...new Set(
      relations.flatMap((relation) => {
        if (partAt(relation.to) === item) return [isContract(relation) ? endName(relation.from) : localName(relation.from)];
        return isDirectlyUsed(item) && partAt(relation.from) === item
          ? [isContract(relation) ? endName(relation.to) : localName(relation.to)]
          : [];
      }),
    ),
  ];
}

function requirementsFor({ element, item }: End): Requirement[] {
  if (!isSystem(element)) return [];
  const own = item?.type === "endpoint" ? (item.requirements ?? []) : [];
  const inherited = (element.requirements ?? []).filter(
    ({ name }) => !own.some((requirement) => isSameRequirement(requirement.name, name)),
  );
  return [...own, ...inherited];
}

function renderRequirements(requirements: Requirement[] = []): string[] {
  if (requirements.length === 0) return [];
  return [`Requirements: ${requirements.map(({ name, value }) => `${name} ${value}`).join("; ")}`];
}

function notApplicableFields(fields: Record<string, unknown>, label = "Not applicable"): string[] {
  const names = Object.keys(fields).filter((name) => isNotApplicable(fields[name]));
  return names.length ? [`${label}: ${names.join("; ")}`] : [];
}

function renderAnnotations(element: Annotations): string[] {
  return [
    ...(element.customFields ?? []).map(({ name, value }) => renderText(`Custom field "${name}"`, value)),
    ...(element.notes ?? []).map((note) => renderText("Business note", note)),
  ];
}

function asBullet(line: string): string {
  return line.startsWith("  - ") ? line : `  - ${line.replace(/^- /, "")}`;
}
