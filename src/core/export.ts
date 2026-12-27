import {
  diagramKindOf,
  isEmpty,
  isNotApplicable,
  valueOf,
  type Annotations,
  type Component,
  type Database,
  type Dataset,
  type Diagram,
  type Endpoint,
  type Field,
  type Evaluation,
  type Llm,
  type Model,
  type ModelRegistry,
  type Monitoring,
  type Prompt,
  type Queue,
  type Training,
  type Table,
  type VectorStore,
  type Requirement,
  type SharedResource,
  type Status,
  type System,
  type Tool,
} from "./diagram.js";
import { exportExperiment } from "./experiment-export.js";
import { fileName } from "./file-name.js";
import { INTEGRATION_FILE, renderIntegration } from "./integration.js";
import { Logic } from "./logic.js";
import { belongsInOverview, involves, listOpenDecisions, renderOpenDecisions, type OpenDecision } from "./open-decisions.js";
import { DEFAULT_PROTOCOL, hasDifferentProtocols, protocolConflicts } from "./protocol.js";
import { isSameRequirement } from "./requirement-name.js";
import {
  elementStatus,
  endName,
  isContract,
  isDirectlyUsed,
  isResponsible,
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
import { joinLines, renderText } from "./text.js";

export interface ExportFile {
  /** Relative to the export folder, with "/" as separator. */
  path: string;
  content: string;
}

/** Where the files go, relative to the export folder. */
export const OVERVIEW_FILE = "overview.md";
export const SYSTEMS_FOLDER = "systems";

export const HEADER = '> Everything below is decided. Ask only about "Open decisions".';

/** Shown instead of a value that the diagram contradicts. */
const UNDECIDED = 'see "Open decisions"';

/**
 * One file per system to build or change, the overview and, when something is
 * integrated, the integration text; nothing when the diagram is empty.
 */
export function exportDiagram(diagram: Diagram): ExportFile[] {
  if (diagramKindOf(diagram) === "experiment") return exportExperiment(diagram);
  if (isEmpty(diagram)) return [];
  const systems = diagram.elements.filter(isSystem);
  const relations = resolveRelations(diagram);
  const decisions = listOpenDecisions(diagram);
  const logic = new Logic(diagram);
  const exported = systems.filter((system) => elementStatus(system) !== "existing");
  const integration = renderIntegration(diagram);
  return [
    ...exported.map((system) => ({
      path: `${SYSTEMS_FOLDER}/${fileName(system.name)}.md`,
      content: renderSystem(system, diagram, relations, decisions, logic),
    })),
    { path: OVERVIEW_FILE, content: renderOverview(diagram, relations, decisions, logic) },
    ...(integration === undefined ? [] : [{ path: INTEGRATION_FILE, content: integration }]),
  ];
}

function renderOverview(
  diagram: Diagram,
  relations: ResolvedRelation[],
  decisions: OpenDecision[],
  logic: Logic,
): string {
  const contracts = relations.filter(isContract);
  const facts = [
    ...(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    ...renderAnnotations(diagram),
  ];
  const notes = logic.elsewhere();
  const systems = diagram.elements.filter(isSystem);
  const resources = diagram.elements.filter(isSharedResource);
  const systemEntries = systems.map((system) =>
    elementStatus(system) === "existing" ? renderExistingSystem(system, diagram, relations, logic) : systemSummary(system, diagram),
  );
  return joinBlocks([
    `# ${diagram.name}\n${HEADER}`,
    joinLines(facts),
    renderSection("Systems", systemEntries),
    renderSection(
      "Shared resources",
      resources.map((resource) => renderSharedResource(resource, diagram, relations, logic)),
    ),
    joinLines(contracts.length ? ["## Relations", ...contracts.map((relation) => `- ${relationTitle(relation)}`)] : []),
    renderSection("Contracts", contracts.map((relation) => renderContract(relation, relations))),
    joinLines(notes.length ? ["## Drawing notes", ...notes] : []),
    renderDecisions(decisions.filter(belongsInOverview)),
  ]);
}

/** All about an existing system, because it has no file of its own. */
function renderExistingSystem(system: System, diagram: Diagram, relations: ResolvedRelation[], logic: Logic): string {
  const summary = joinLines([
    `### ${system.name}`,
    systemFacts(system, diagram),
    ...renderRelations(relations.filter(({ from }) => from.element === system && !from.item)),
    ...renderAnnotations(system),
    ...logic.of(system.id),
  ]);
  // One heading level below the system.
  return [summary, ...(system.items ?? []).map((item) => `#${renderItem(item, relations, logic)}`)].join("\n\n");
}

/**
 * The same text wherever the contract appears, with any `linesAfter` below it.
 * The protocol of the relation prevails over the endpoint's.
 */
export function renderContract(
  relation: ResolvedRelation,
  relations: ResolvedRelation[],
  linesAfter: string[] = [],
): string {
  const { protocol, endpoint, sync, timeout, onFailure } = relation.details;
  const source = partAt(relation.from);
  const target = partAt(relation.to);
  const ownProtocol = target?.type === "endpoint" ? (target.protocol ?? DEFAULT_PROTOCOL) : undefined;
  const isUndecided = protocol ? hasDifferentProtocols(relation) : protocolConflicts(target, relations).length > 0;
  const usedProtocol = isUndecided ? UNDECIDED : valueOf(protocol ?? ownProtocol);
  return joinLines([
    `### ${relationTitle(relation)}`,
    ...(usedProtocol ? [`- Protocol: ${usedProtocol}`] : []),
    ...(sync === undefined ? [] : [`- Mode: ${syncMode(sync)}`]),
    ...(timeout ? [`- Timeout: ${timeout}`] : []),
    ...(valueOf(onFailure) ? [`- On failure: ${valueOf(onFailure)}`] : []),
    ...renderNotApplicable({ protocol, "destination endpoint": endpoint, "failure behavior": onFailure }),
    ...renderAnnotations(relation.details),
    // Who consumes from a queue needs its topics as much as who publishes to it.
    ...(source && isDirectlyUsed(source) ? [...itemFacts(source), ...renderAnnotations(source)] : []),
    ...(target?.type === "tool" ? renderUsers([sourceName(relation)]) : []),
    ...(target ? itemFacts(target) : []),
    ...renderRequirements(requirementsFor(relation.to)).map((line) => `- ${line}`),
    ...(target ? renderAnnotations(target) : []),
    ...linesAfter,
  ]);
}

/** The relations that start at one element. Details of a contract are left to it. */
function renderRelations(relations: ResolvedRelation[]): string[] {
  if (relations.length === 0) return [];
  const targets = relations.map((relation) => {
    const facts = isContract(relation) ? [] : relationDetails(relation);
    return facts.length ? `${targetName(relation)} (${facts.join(", ")})` : targetName(relation);
  });
  const internal = relations.filter((relation) => !isContract(relation));
  return [
    `- Relations: ${targets.join("; ")}`,
    ...internal.flatMap((relation) =>
      renderAnnotations(relation.details, ` for ${targetName(relation)}`),
    ),
  ];
}

/** Without the system's name when the relation stays inside it. */
function targetName(relation: ResolvedRelation): string {
  return isContract(relation) ? endName(relation.to) : localName(relation.to);
}

function sourceName(relation: ResolvedRelation): string {
  return isContract(relation) ? endName(relation.from) : localName(relation.from);
}

function localName({ element, item }: End): string {
  return (item ?? element).name;
}

function renderUsers(names: string[]): string[] {
  return names.length ? [`- Used by: ${[...new Set(names)].join("; ")}`] : [];
}

/** Who uses a tool, a database or a queue. Whoever consumes from a queue is where a relation from it arrives. */
function usersOf(item: Item | SharedResource | import("./diagram.js").ExperimentBox, relations: ResolvedRelation[]): string[] {
  if (item.type !== "tool" && !isDirectlyUsed(item)) return [];
  return relations.flatMap((relation) => {
    if (partAt(relation.to) === item) return [sourceName(relation)];
    return isDirectlyUsed(item) && partAt(relation.from) === item ? [targetName(relation)] : [];
  });
}

function relationDetails(relation: ResolvedRelation): string[] {
  const { protocol: declared, endpoint, sync, timeout, onFailure: failure } = relation.details;
  const protocol = valueOf(declared);
  const onFailure = valueOf(failure);
  return [
    ...(protocol ? [hasDifferentProtocols(relation) ? `protocol: ${UNDECIDED}` : protocol] : []),
    ...(sync === undefined ? [] : [syncMode(sync)]),
    ...(timeout ? [`timeout ${timeout}`] : []),
    ...(onFailure ? [`on failure: ${onFailure}`] : []),
    ...notApplicableFields(
      { protocol: declared, "destination endpoint": endpoint, "failure behavior": failure },
      "not applicable",
    ),
  ];
}

function syncMode(sync: boolean): string {
  return sync ? "sync" : "async";
}

function renderSystem(
  system: System,
  diagram: Diagram,
  relations: ResolvedRelation[],
  decisions: OpenDecision[],
  logic: Logic,
): string {
  const contracts = relations
    .filter(isContract)
    .filter(({ from, to }) => isResponsible(system, from.element, diagram) || isResponsible(system, to.element, diagram));
  const owned = diagram.elements.filter(isSharedResource).filter((resource) => isResponsible(system, resource, diagram));
  const workWith = (status: Status) => [
    ...(system.items ?? [])
      .filter((item) => itemStatus(item, system) === status)
      .map((item) => renderItem(item, relations, logic)),
    ...owned
      .filter((resource) => elementStatus(resource) === status)
      .map((resource) => renderSharedResource(resource, diagram, relations, logic)),
  ];
  return joinBlocks([
    `# ${system.name}\n${HEADER}`,
    systemFacts(system, diagram),
    joinLines([
      ...renderRelations(relations.filter(({ from }) => from.element === system && !from.item)),
      ...renderAnnotations(system),
      ...logic.of(system.id),
    ]),
    renderSection("Build", workWith("build")),
    renderSection("Change", workWith("change")),
    renderSection("Do not modify", [
      ...workWith("existing"),
      ...renderCounterparts(system, diagram, contracts),
    ]),
    renderSection("Contracts", contracts.map((relation) => renderContract(relation, relations))),
    renderDecisions(decisions.filter((decision) => involves(decision, system, diagram))),
  ]);
}

/**
 * What the system must not modify on the other side of its contracts, in the
 * order of the diagram: what already exists, and the shared resources of
 * others, whatever their status. How to use it is left to the contract.
 */
function renderCounterparts(system: System, diagram: Diagram, contracts: ResolvedRelation[]): string[] {
  const ends = contracts.flatMap(({ from, to }) => [from, to]);
  return diagram.elements
    .filter((other) => !isResponsible(system, other, diagram) && ends.some((end) => end.element === other))
    .flatMap((other) => {
      if (isSharedResource(other)) return [sharedResourceSummary(other, diagram)];
      if (!isSystem(other)) return [];
      if (elementStatus(other) === "existing") return [systemSummary(other, diagram)];
      return (other.items ?? [])
        .filter((item) => itemStatus(item, other) === "existing" && ends.some((end) => end.item === item))
        .map((item) => `### ${endName({ element: other, item })}`);
    });
}

/** Enough to work with a system. What the author adds to an existing one is included, because it has no file of its own. */
export function systemSummary(system: System, diagram: Diagram): string {
  const annotations = elementStatus(system) === "existing" ? renderAnnotations(system) : [];
  return joinLines([`### ${system.name}`, systemFacts(system, diagram), ...annotations]);
}

function systemFacts(system: System, diagram: Diagram): string {
  const facts = statusAndProject(system, diagram);
  if (system.kind) facts.push(`Kind: ${system.kind}`);
  const stack = valueOf(system.stack);
  if (stack) facts.push(`Stack: ${stack}`);
  if (system.repository) facts.push(`Repo: ${system.repository}`);
  return joinLines([
    facts.join(" | "),
    ...notApplicableFields({ stack: system.stack }),
    ...renderRequirements(system.requirements),
  ]);
}

function statusAndProject(element: System | SharedResource, diagram: Diagram): string[] {
  const project = projectName(diagram, element);
  return [`Status: ${elementStatus(element)}`, ...(project === undefined ? [] : [`Project: ${project}`])];
}

/** Everything that applies to one end: its own requirements prevail over the system's. */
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

/** Empty when it has no entries. */
export function renderSection(title: string, entries: string[]): string {
  return entries.length ? `## ${title}\n${entries.join("\n\n")}` : "";
}

export function renderDecisions(decisions: OpenDecision[]): string {
  return renderSection("Open decisions", decisions.length ? [renderOpenDecisions(decisions)] : []);
}

/** A whole file. Empty blocks are left out. */
export function joinBlocks(blocks: string[]): string {
  return `${blocks.filter((block) => block !== "").join("\n\n")}\n`;
}

function renderItem(item: Item, relations: ResolvedRelation[], logic: Logic): string {
  return joinLines([`### ${item.name}`, ...itemDetails(item, relations), ...logic.of(item.id)]);
}

/** The same text wherever the shared resource is described in full. Its logic is internal, so it is only there if given. */
export function renderSharedResource(
  resource: SharedResource,
  diagram: Diagram,
  relations: ResolvedRelation[],
  logic?: Logic,
): string {
  return joinLines([
    sharedResourceSummary(resource, diagram),
    ...itemDetails(resource, relations),
    ...(logic?.of(resource.id) ?? []),
  ]);
}

function sharedResourceSummary(resource: SharedResource, diagram: Diagram): string {
  const ownerName =
    resource.type === "table"
      ? nameOfId(diagram, resource.owner)
      : diagram.elements.find(({ id }) => id === resource.owner)?.name;
  const facts = [...statusAndProject(resource, diagram), ...(ownerName ? [`Owner: ${ownerName}`] : [])];
  return joinLines([
    `### ${resource.name}`,
    facts.join(" | "),
    ...notApplicableFields({ owner: resource.owner }),
  ]);
}

function itemDetails(item: Item | SharedResource | import("./diagram.js").ExperimentBox, relations: ResolvedRelation[]): string[] {
  const isUndecided = protocolConflicts(item, relations).length > 0;
  return [
    ...(item.type === "endpoint"
      ? [`- Protocol: ${isUndecided ? UNDECIDED : (item.protocol ?? DEFAULT_PROTOCOL)}`]
      : []),
    ...itemFacts(item),
    ...(item.type === "endpoint" ? renderRequirements(item.requirements).map((line) => `- ${line}`) : []),
    ...renderRelations(relations.filter(({ from }) => partAt(from) === item)),
    ...renderUsers(usersOf(item, relations)),
    ...renderAnnotations(item),
  ];
}

/** Everything but what depends on where it is shown: the protocol and the requirements. */
function itemFacts(item: Item | SharedResource | import("./diagram.js").ExperimentBox): string[] {
  switch (item.type) {
    case "endpoint":
      return endpointFacts(item);
    case "component":
      return componentFacts(item);
    case "tool":
      return toolFacts(item);
    case "model":
      return modelFacts(item);
    case "training":
      return trainingFacts(item);
    case "evaluation":
      return evaluationFacts(item);
    case "monitoring":
      return monitoringFacts(item);
    case "llm":
      return llmFacts(item);
    case "prompt":
      return promptFacts(item);
    case "database":
      return databaseFacts(item);
    case "queue":
      return queueFacts(item);
    case "dataset":
      return datasetFacts(item);
    case "modelRegistry":
      return modelRegistryFacts(item);
    case "vectorStore":
      return vectorStoreFacts(item);
    case "table":
      return tableFacts(item);
    default:
      return [];
  }
}

function endpointFacts({ input, output, errors, authentication, serving, sla, fallback }: Endpoint): string[] {
  const codes = valueOf(errors) ?? [];
  return [
    ...renderFields("Input", valueOf(input)),
    ...renderFields("Output", valueOf(output)),
    ...(codes.length ? ["- Errors:", ...codes.map((error) => `  - ${error}`)] : []),
    ...(valueOf(authentication) ? [`- Authentication: ${valueOf(authentication)}`] : []),
    ...(serving ? [`- Serving: ${serving}`] : []),
    ...(valueOf(sla) ? [`- SLA: ${valueOf(sla)}`] : []),
    ...(valueOf(fallback) ? [`- Fallback: ${valueOf(fallback)}`] : []),
    ...renderNotApplicable({ input, output, "error responses": errors, authentication, sla, fallback }),
  ];
}

function componentFacts({ kind, responsibility }: Component): string[] {
  return [
    ...(kind ? [`- Kind: ${kind}`] : []),
    ...(responsibility ? [renderText("Responsibility", responsibility)] : []),
  ];
}

function modelFacts({ task, modelType, version, input, output, latency, targetCost }: Model): string[] {
  return [
    "- Type: model",
    ...(task ? [`- Task: ${task}`] : []),
    ...(modelType ? [`- Model type: ${modelType}`] : []),
    ...(version ? [`- Version: ${version}`] : []),
    ...renderFields("Input", input),
    ...renderFields("Output", output),
    ...(valueOf(latency) ? [`- Latency: ${valueOf(latency)}`] : []),
    ...(valueOf(targetCost) ? [`- Target cost: ${valueOf(targetCost)}`] : []),
    ...renderNotApplicable({ latency, "target cost": targetCost }),
  ];
}

function trainingFacts({ trigger, inputData, outputArtifact }: Training): string[] {
  return [
    "- Type: training",
    ...(trigger ? [`- Trigger: ${trigger}`] : []),
    ...(inputData ? [`- Input data: ${inputData}`] : []),
    ...(outputArtifact ? [`- Output artifact: ${outputArtifact}`] : []),
  ];
}

function evaluationFacts({ metric, promotionThreshold, evaluationSet }: Evaluation): string[] {
  return [
    "- Type: evaluation",
    ...(metric ? [`- Metric: ${metric}`] : []),
    ...(promotionThreshold ? [`- Promotion threshold: ${promotionThreshold}`] : []),
    ...(evaluationSet ? [`- Evaluation set: ${evaluationSet}`] : []),
  ];
}

function monitoringFacts({ measures, threshold, action }: Monitoring): string[] {
  return [
    "- Type: monitoring",
    ...(measures ? [`- Measures: ${measures}`] : []),
    ...(threshold ? [`- Threshold: ${threshold}`] : []),
    ...(action ? [`- Action: ${action}`] : []),
  ];
}

function llmFacts({ model, parameters }: Llm): string[] {
  return [
    "- Type: llm",
    ...(model ? [`- Model: ${model}`] : []),
    ...(valueOf(parameters) ? [`- Parameters: ${valueOf(parameters)}`] : []),
    ...renderNotApplicable({ parameters }),
  ];
}

function promptFacts({ version, text }: Prompt): string[] {
  return [
    "- Type: prompt",
    ...(version ? [`- Version: ${version}`] : []),
    ...(text ? [renderText("Prompt", text)] : []),
  ];
}

function toolFacts({ description, input, output }: Tool): string[] {
  const text = valueOf(description);
  return [
    "- Type: tool",
    ...(text ? [renderText("Description", text)] : []),
    ...renderFields("Input", valueOf(input)),
    ...renderFields("Output", valueOf(output)),
    ...renderNotApplicable({ description, input, output }),
  ];
}

function databaseFacts({ technology, entities }: Database): string[] {
  return [
    "- Type: database",
    ...(valueOf(technology) ? [`- Technology: ${valueOf(technology)}`] : []),
    ...(entities?.length ? [`- Entities: ${entities.join("; ")}`] : []),
    ...renderNotApplicable({ technology }),
  ];
}

function datasetFacts({ schema, updateFrequency, pii }: Dataset): string[] {
  return [
    "- Type: dataset",
    ...renderFields("Schema", schema),
    ...(valueOf(updateFrequency) ? [`- Update frequency: ${valueOf(updateFrequency)}`] : []),
    ...(pii === undefined ? [] : [`- PII: ${pii ? "yes" : "no"}`]),
    ...renderNotApplicable({ "update frequency": updateFrequency }),
  ];
}

function modelRegistryFacts({ stages, promotionRule }: ModelRegistry): string[] {
  return [
    "- Type: modelRegistry",
    ...(stages?.length ? [`- Stages: ${stages.join("; ")}`] : []),
    ...(promotionRule ? [`- Promotion rule: ${promotionRule}`] : []),
  ];
}

function vectorStoreFacts({ embedding, chunking, topK }: VectorStore): string[] {
  return [
    "- Type: vectorStore",
    ...(embedding ? [`- Embedding: ${embedding}`] : []),
    ...(chunking ? [`- Chunking: ${chunking}`] : []),
    ...(topK ? [`- Top k: ${topK}`] : []),
  ];
}

function tableFacts({ columns, source }: Table): string[] {
  const shown = formatTableSource(source);
  return [
    "- Type: table",
    ...renderColumns(columns),
    ...(shown ? [`- Source: ${shown}`] : []),
  ];
}

export function formatTableSource(source: Table["source"]): string | undefined {
  if (!source) return undefined;
  if (typeof source === "string") return source;
  return source.location ? `${source.kind}: ${source.location}` : source.kind;
}

function renderColumns(columns: Table["columns"] = []): string[] {
  if (!columns?.length) return [];
  return [`- Columns: ${columns.map(renderColumn).join(", ")}`];
}

function renderColumn({ name, type, key }: { name: string; type?: string; key?: string }): string {
  const details = [type, key].filter(Boolean);
  return details.length ? `${name} (${details.join(", ")})` : name;
}

function queueFacts({ technology, topics = [] }: Queue): string[] {
  return [
    "- Type: queue",
    ...(valueOf(technology) ? [`- Technology: ${valueOf(technology)}`] : []),
    ...topics.flatMap(({ name, fields }) => {
      const label = `Topic "${name}"`;
      return fields?.length ? renderFields(label, fields) : [`- ${label}`];
    }),
    ...renderNotApplicable({ technology }),
  ];
}

/** The names of the fields that do not apply, in a text of their own so that they cannot pass for a value. */
function notApplicableFields(fields: Record<string, unknown>, label = "Not applicable"): string[] {
  const names = Object.keys(fields).filter((name) => isNotApplicable(fields[name]));
  return names.length ? [`${label}: ${names.join("; ")}`] : [];
}

function renderNotApplicable(fields: Record<string, unknown>): string[] {
  return notApplicableFields(fields, "- Not applicable");
}

/** One line when no field has a note, one line per field otherwise. */
function renderFields(label: string, fields: Field[] = []): string[] {
  if (fields.length === 0) return [];
  if (fields.some((field) => field.note)) {
    return [
      `- ${label}:`,
      ...fields.map((field) => `  - ${renderField(field)}${field.note ? `: ${field.note}` : ""}`),
    ];
  }
  return [`- ${label}: ${fields.map(renderField).join(", ")}`];
}

function renderField({ name, type, required }: Field): string {
  const details = [];
  if (type) details.push(type);
  if (required !== undefined) details.push(required ? "required" : "optional");
  return details.length ? `${name} (${details.join(", ")})` : name;
}

/** What the author adds to any element. The suffix tells which relation it is about. */
function renderAnnotations(element: Annotations, suffix = ""): string[] {
  return [
    ...(element.customFields ?? []).map(({ name, value }) => renderText(`Custom field "${name}"${suffix}`, value)),
    ...(element.notes ?? []).map((note) => renderText(`Business note${suffix}`, note)),
  ];
}
