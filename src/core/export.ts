import type {
  Annotations,
  Component,
  Database,
  Diagram,
  Endpoint,
  Field,
  Queue,
  Relation,
  Requirement,
  SharedResource,
  Status,
  System,
  Tool,
} from "./diagram.js";
import { fileName } from "./file-name.js";
import { isSameRequirement } from "./requirement-name.js";

export interface ExportFile {
  /** Relative to the export folder, with "/" as separator. */
  path: string;
  content: string;
}

/** Where the files go, relative to the export folder. */
export const OVERVIEW_FILE = "overview.md";
export const SYSTEMS_FOLDER = "systems";

const HEADER = '> Everything below is decided. Ask only about "Open decisions".';

/** One file per system to build or change, and the overview; nothing when the diagram is empty. */
export function exportDiagram(diagram: Diagram): ExportFile[] {
  if (diagram.elements.length === 0) return [];
  const systems = diagram.elements.filter(isSystem);
  const relations = resolveRelations(diagram);
  const exported = systems.filter((system) => elementStatus(system) !== "existing");
  return [
    ...exported.map((system) => ({
      path: `${SYSTEMS_FOLDER}/${fileName(system.name)}.md`,
      content: renderSystem(system, diagram.elements, relations),
    })),
    { path: OVERVIEW_FILE, content: renderOverview(diagram, relations) },
  ];
}

function renderOverview(diagram: Diagram, relations: ResolvedRelation[]): string {
  const contracts = relations.filter(isContract);
  const facts = [
    ...(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    ...renderAnnotations(diagram),
  ];
  const systems = diagram.elements.filter(isSystem);
  const resources = diagram.elements.filter((element) => !isSystem(element));
  const systemEntries = systems.map((system) =>
    elementStatus(system) === "existing"
      ? renderExistingSystem(system, relations)
      : `### ${system.name}\n${systemFacts(system)}`,
  );
  return joinBlocks([
    `# ${diagram.name}\n${HEADER}`,
    joinLines(facts),
    renderSection("Systems", systemEntries),
    renderSection("Shared resources", resources.map((resource) => renderSharedResource(resource, systems, relations))),
    joinLines(contracts.length ? ["## Relations", ...contracts.map((relation) => `- ${relationTitle(relation)}`)] : []),
    renderSection("Contracts", contracts.map(renderContract)),
  ]);
}

/** All about an existing system, because it has no file of its own. */
function renderExistingSystem(system: System, relations: ResolvedRelation[]): string {
  const summary = joinLines([
    `### ${system.name}`,
    systemFacts(system),
    ...renderRelations(relations.filter(({ from }) => from.element === system && !from.item)),
    ...renderAnnotations(system),
  ]);
  // One heading level below the system.
  return [summary, ...(system.items ?? []).map((item) => `#${renderItem(item, relations)}`)].join("\n\n");
}

type Item = Endpoint | Component | Tool | Database | Queue;

/** One end of a relation: a whole system, an item inside it, or a shared resource. */
interface End {
  element: System | SharedResource;
  item?: Item;
}

function isSystem(element: System | SharedResource): element is System {
  return element.type === "system";
}

/** What an end is, unless it is a whole system. */
function partAt({ element, item }: End): Item | undefined {
  return isSystem(element) ? item : element;
}

/** A relation with its two ends, instead of their ids. */
interface ResolvedRelation {
  details: Relation;
  from: End;
  to: End;
}

function resolveRelations(diagram: Diagram): ResolvedRelation[] {
  const ends = new Map<string, End>();
  for (const element of diagram.elements) {
    ends.set(element.id, { element });
    if (!isSystem(element)) continue;
    for (const item of element.items ?? []) ends.set(item.id, { element, item });
  }
  // The validation has already rejected ids that do not exist.
  return (diagram.relations ?? []).map((relation) => ({
    details: relation,
    from: ends.get(relation.from)!,
    to: ends.get(relation.to)!,
  }));
}

function endName({ element, item }: End): string {
  return item ? `${element.name} ${item.name}` : element.name;
}

function relationTitle({ from, to }: ResolvedRelation): string {
  return `${endName(from)} -> ${endName(to)}`;
}

/** The same text wherever the contract appears. The protocol of the relation prevails over the endpoint's. */
function renderContract(relation: ResolvedRelation): string {
  const { protocol, sync, timeout, onFailure } = relation.details;
  const source = partAt(relation.from);
  const target = partAt(relation.to);
  const usedProtocol = protocol ?? (target?.type === "endpoint" ? endpointProtocol(target) : undefined);
  return joinLines([
    `### ${relationTitle(relation)}`,
    ...(usedProtocol ? [`- Protocol: ${usedProtocol}`] : []),
    ...(sync === undefined ? [] : [`- Mode: ${syncMode(sync)}`]),
    ...(timeout ? [`- Timeout: ${timeout}`] : []),
    ...(onFailure ? [`- On failure: ${onFailure}`] : []),
    ...renderAnnotations(relation.details),
    // Who consumes from a queue needs its topics as much as who publishes to it.
    ...(source && isResource(source) ? [...itemFacts(source), ...renderAnnotations(source)] : []),
    ...(target?.type === "tool" ? renderUsers([sourceName(relation)]) : []),
    ...(target ? itemFacts(target) : []),
    ...renderRequirements(requirementsFor(relation.to)).map((line) => `- ${line}`),
    ...(target ? renderAnnotations(target) : []),
  ]);
}

function isContract({ from, to }: ResolvedRelation): boolean {
  return from.element !== to.element;
}

/** The relations that start at one element. Details between systems are left to the contract. */
function renderRelations(relations: ResolvedRelation[]): string[] {
  if (relations.length === 0) return [];
  const targets = relations.map((relation) => {
    const facts = isContract(relation) ? [] : relationDetails(relation.details);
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
function usersOf(item: Item, relations: ResolvedRelation[]): string[] {
  if (item.type !== "tool" && !isResource(item)) return [];
  return relations.flatMap((relation) => {
    if (partAt(relation.to) === item) return [sourceName(relation)];
    return isResource(item) && partAt(relation.from) === item ? [targetName(relation)] : [];
  });
}

function isResource(item: Item): item is Database | Queue {
  return item.type === "database" || item.type === "queue";
}

function relationDetails({ protocol, sync, timeout, onFailure }: Relation): string[] {
  return [
    ...(protocol ? [protocol] : []),
    ...(sync === undefined ? [] : [syncMode(sync)]),
    ...(timeout ? [`timeout ${timeout}`] : []),
    ...(onFailure ? [`on failure: ${onFailure}`] : []),
  ];
}

function syncMode(sync: boolean): string {
  return sync ? "sync" : "async";
}

function renderSystem(system: System, elements: Diagram["elements"], relations: ResolvedRelation[]): string {
  const contracts = relations.filter(
    (relation) => isContract(relation) && [relation.from, relation.to].some((end) => isResponsible(system, end.element)),
  );
  const systems = elements.filter(isSystem);
  const owned = elements.filter((element) => !isSystem(element)).filter((resource) => isResponsible(system, resource));
  const workWith = (status: Status) => [
    ...(system.items ?? [])
      .filter((item) => itemStatus(item, system) === status)
      .map((item) => renderItem(item, relations)),
    ...owned
      .filter((resource) => elementStatus(resource) === status)
      .map((resource) => renderSharedResource(resource, systems, relations)),
  ];
  return joinBlocks([
    `# ${system.name}\n${HEADER}`,
    systemFacts(system),
    joinLines([
      ...renderRelations(relations.filter(({ from }) => from.element === system && !from.item)),
      ...renderAnnotations(system),
    ]),
    renderSection("Build", workWith("build")),
    renderSection("Change", workWith("change")),
    renderSection("Already exists, do not modify", [
      ...workWith("existing"),
      ...renderCounterparts(system, elements, contracts),
    ]),
    renderSection("Contracts", contracts.map(renderContract)),
  ]);
}

/**
 * What the system must not modify on the other side of its contracts, in the
 * order of the diagram: what already exists, and the shared resources of
 * others, whatever their status. How to use it is left to the contract.
 */
function renderCounterparts(system: System, elements: Diagram["elements"], contracts: ResolvedRelation[]): string[] {
  const ends = contracts.flatMap(({ from, to }) => [from, to]);
  const systems = elements.filter(isSystem);
  return elements
    .filter((other) => !isResponsible(system, other) && ends.some((end) => end.element === other))
    .flatMap((other) => {
      if (!isSystem(other)) return [sharedResourceSummary(other, systems)];
      if (elementStatus(other) === "existing") {
        return [joinLines([`### ${other.name}`, systemFacts(other), ...renderAnnotations(other)])];
      }
      return (other.items ?? [])
        .filter((item) => itemStatus(item, other) === "existing" && ends.some((end) => end.item === item))
        .map((item) => `### ${endName({ element: other, item })}`);
    });
}

/** For itself and for the shared resources it owns. */
function isResponsible(system: System, element: System | SharedResource): boolean {
  return isSystem(element) ? element === system : element.owner === system.id;
}

function elementStatus(element: System | SharedResource): Status {
  return element.status ?? "build";
}

function itemStatus(item: Item, system: System): Status {
  return item.status ?? elementStatus(system);
}

function systemFacts(system: System): string {
  const facts = [`Status: ${elementStatus(system)}`];
  if (system.stack) facts.push(`Stack: ${system.stack}`);
  if (system.repository) facts.push(`Repo: ${system.repository}`);
  return joinLines([facts.join(" | "), ...renderRequirements(system.requirements)]);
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
function renderSection(title: string, entries: string[]): string {
  return entries.length ? `## ${title}\n${entries.join("\n\n")}` : "";
}

/** A whole file. Empty blocks are left out. */
function joinBlocks(blocks: string[]): string {
  return `${blocks.filter((block) => block !== "").join("\n\n")}\n`;
}

function renderItem(item: Item, relations: ResolvedRelation[]): string {
  return joinLines([`### ${item.name}`, ...itemDetails(item, relations)]);
}

/** The same text wherever the shared resource is described in full. */
function renderSharedResource(resource: SharedResource, systems: System[], relations: ResolvedRelation[]): string {
  return joinLines([sharedResourceSummary(resource, systems), ...itemDetails(resource, relations)]);
}

function sharedResourceSummary(resource: SharedResource, systems: System[]): string {
  const owner = systems.find(({ id }) => id === resource.owner);
  const facts = [`Status: ${elementStatus(resource)}`, ...(owner ? [`Owner: ${owner.name}`] : [])];
  return `### ${resource.name}\n${facts.join(" | ")}`;
}

function itemDetails(item: Item, relations: ResolvedRelation[]): string[] {
  return [
    ...(item.type === "endpoint" ? [`- Protocol: ${endpointProtocol(item)}`] : []),
    ...itemFacts(item),
    ...(item.type === "endpoint" ? renderRequirements(item.requirements).map((line) => `- ${line}`) : []),
    ...renderRelations(relations.filter(({ from }) => partAt(from) === item)),
    ...renderUsers(usersOf(item, relations)),
    ...renderAnnotations(item),
  ];
}

function endpointProtocol(endpoint: Endpoint): string {
  return endpoint.protocol ?? "HTTP";
}

/** Everything but what depends on where it is shown: the protocol and the requirements. */
function itemFacts(item: Item): string[] {
  switch (item.type) {
    case "endpoint":
      return endpointFacts(item);
    case "component":
      return componentFacts(item);
    case "tool":
      return toolFacts(item);
    case "database":
      return databaseFacts(item);
    case "queue":
      return queueFacts(item);
  }
}

function endpointFacts(endpoint: Endpoint): string[] {
  return [
    ...renderFields("Input", endpoint.input),
    ...renderFields("Output", endpoint.output),
    ...(endpoint.errors?.length ? ["- Errors:", ...endpoint.errors.map((error) => `  - ${error}`)] : []),
    ...(endpoint.authentication ? [`- Authentication: ${endpoint.authentication}`] : []),
  ];
}

function componentFacts(component: Component): string[] {
  return component.responsibility ? [renderText("Responsibility", component.responsibility)] : [];
}

function toolFacts(tool: Tool): string[] {
  return [
    "- Type: tool",
    ...(tool.description ? [renderText("Description", tool.description)] : []),
    ...renderFields("Input", tool.input),
    ...renderFields("Output", tool.output),
  ];
}

function databaseFacts({ technology, entities }: Database): string[] {
  return [
    "- Type: database",
    ...(technology ? [`- Technology: ${technology}`] : []),
    ...(entities?.length ? [`- Entities: ${entities.join("; ")}`] : []),
  ];
}

function queueFacts({ technology, topics = [] }: Queue): string[] {
  return [
    "- Type: queue",
    ...(technology ? [`- Technology: ${technology}`] : []),
    ...topics.flatMap(({ name, fields }) => {
      const label = `Topic "${name}"`;
      return fields?.length ? renderFields(label, fields) : [`- ${label}`];
    }),
  ];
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

/** Drops the blank line a code fence leaves at the end of a block. */
function joinLines(lines: string[]): string {
  return lines.join("\n").replace(/\n$/, "");
}

/**
 * The author's text, unchanged. Several lines go in a code fence: without it,
 * a line such as "## Build" would become part of the export's structure.
 */
function renderText(label: string, text: string): string {
  if (!/[\r\n]/.test(text)) return `- ${label}: ${text}`;
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `- ${label}:\n\n${fence}text\n${text}\n${fence}\n`;
}
