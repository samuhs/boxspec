import type { Component, Diagram, Endpoint, Field, Relation, Status, System } from "./diagram.js";
import { fileName } from "./file-name.js";

export interface ExportFile {
  /** Relative to the export folder, with "/" as separator. */
  path: string;
  content: string;
}

/** Where the files go, relative to the export folder. */
export const OVERVIEW_FILE = "overview.md";
export const SYSTEMS_FOLDER = "systems";

const HEADER = '> Everything below is decided. Ask only about "Open decisions".';

/** One file per system to build or change, and the overview; nothing when there are no systems. */
export function exportDiagram(diagram: Diagram): ExportFile[] {
  const systems = diagram.elements;
  const relations = resolveRelations(diagram);
  if (systems.length === 0) return [];
  const exported = systems.filter((system) => systemStatus(system) !== "existing");
  return [
    ...exported.map((system) => ({
      path: `${SYSTEMS_FOLDER}/${fileName(system.name)}.md`,
      content: renderSystem(system, systems, relations),
    })),
    { path: OVERVIEW_FILE, content: renderOverview(diagram, relations) },
  ];
}

function renderOverview(diagram: Diagram, relations: ResolvedRelation[]): string {
  const contracts = relations.filter(isContract);
  const facts = [
    ...(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    ...renderNotes(diagram.notes),
  ];
  const systems = diagram.elements.map((system) =>
    systemStatus(system) === "existing"
      ? renderExistingSystem(system, relations)
      : `### ${system.name}\n${systemFacts(system)}`,
  );
  return joinBlocks([
    `# ${diagram.name}\n${HEADER}`,
    joinLines(facts),
    renderSection("Systems", systems),
    joinLines(contracts.length ? ["## Relations", ...contracts.map((relation) => `- ${relationTitle(relation)}`)] : []),
    renderSection("Contracts", contracts.map(renderContract)),
  ]);
}

/** All about an existing system, because it has no file of its own. */
function renderExistingSystem(system: System, relations: ResolvedRelation[]): string {
  const summary = joinLines([
    `### ${system.name}`,
    systemFacts(system),
    ...renderRelations(relations.filter(({ from }) => from.system === system && !from.item)),
    ...renderNotes(system.notes),
  ]);
  // One heading level below the system.
  return [summary, ...(system.items ?? []).map((item) => `#${renderItem(item, relations)}`)].join("\n\n");
}

type Item = Endpoint | Component;

/** One end of a relation: a whole system, or an item inside it. */
interface End {
  system: System;
  item?: Item;
}

/** A relation with its two ends, instead of their ids. */
interface ResolvedRelation {
  details: Relation;
  from: End;
  to: End;
}

function resolveRelations(diagram: Diagram): ResolvedRelation[] {
  const ends = new Map<string, End>();
  for (const system of diagram.elements) {
    ends.set(system.id, { system });
    for (const item of system.items ?? []) ends.set(item.id, { system, item });
  }
  // The validation has already rejected ids that do not exist.
  return (diagram.relations ?? []).map((relation) => ({
    details: relation,
    from: ends.get(relation.from)!,
    to: ends.get(relation.to)!,
  }));
}

function endName({ system, item }: End): string {
  return item ? `${system.name} ${item.name}` : system.name;
}

function relationTitle({ from, to }: ResolvedRelation): string {
  return `${endName(from)} -> ${endName(to)}`;
}

/** The same text wherever the contract appears. The protocol of the relation prevails over the endpoint's. */
function renderContract(relation: ResolvedRelation): string {
  const { protocol, sync, timeout, onFailure, notes } = relation.details;
  const target = relation.to.item;
  const usedProtocol = protocol ?? (target?.type === "endpoint" ? endpointProtocol(target) : undefined);
  return joinLines([
    `### ${relationTitle(relation)}`,
    ...(usedProtocol ? [`- Protocol: ${usedProtocol}`] : []),
    ...(sync === undefined ? [] : [`- Mode: ${syncMode(sync)}`]),
    ...(timeout ? [`- Timeout: ${timeout}`] : []),
    ...(onFailure ? [`- On failure: ${onFailure}`] : []),
    ...renderNotes(notes),
    ...(target ? [...itemFacts(target), ...renderNotes(target.notes)] : []),
  ]);
}

function isContract({ from, to }: ResolvedRelation): boolean {
  return from.system !== to.system;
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
      (relation.details.notes ?? []).map((note) => renderText(`Business note for ${targetName(relation)}`, note)),
    ),
  ];
}

/** Without the system's name when the relation stays inside it. */
function targetName(relation: ResolvedRelation): string {
  return isContract(relation) ? endName(relation.to) : (relation.to.item ?? relation.to.system).name;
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

function renderSystem(system: System, systems: System[], relations: ResolvedRelation[]): string {
  const contracts = relations.filter(
    (relation) => isContract(relation) && (relation.from.system === system || relation.to.system === system),
  );
  const itemsWith = (status: Status) =>
    (system.items ?? [])
      .filter((item) => itemStatus(item, system) === status)
      .map((item) => renderItem(item, relations));
  return joinBlocks([
    `# ${system.name}\n${HEADER}`,
    systemFacts(system),
    joinLines([
      ...renderRelations(relations.filter(({ from }) => from.system === system && !from.item)),
      ...renderNotes(system.notes),
    ]),
    renderSection("Build", itemsWith("build")),
    renderSection("Change", itemsWith("change")),
    renderSection("Already exists, do not modify", [
      ...itemsWith("existing"),
      ...renderExistingCounterparts(system, systems, contracts),
    ]),
    renderSection("Contracts", contracts.map(renderContract)),
  ]);
}

/**
 * What already exists on the other side of the contracts of a system, in the
 * order of the diagram. How to use it is left to the contract.
 */
function renderExistingCounterparts(system: System, systems: System[], contracts: ResolvedRelation[]): string[] {
  const ends = contracts.flatMap(({ from, to }) => [from, to]);
  return systems
    .filter((other) => other !== system && ends.some((end) => end.system === other))
    .flatMap((other) => {
      if (systemStatus(other) === "existing") {
        return [joinLines([`### ${other.name}`, systemFacts(other), ...renderNotes(other.notes)])];
      }
      return (other.items ?? [])
        .filter((item) => itemStatus(item, other) === "existing" && ends.some((end) => end.item === item))
        .map((item) => `### ${endName({ system: other, item })}`);
    });
}

function systemStatus(system: System): Status {
  return system.status ?? "build";
}

function itemStatus(item: Item, system: System): Status {
  return item.status ?? systemStatus(system);
}

function systemFacts(system: System): string {
  const facts = [`Status: ${systemStatus(system)}`];
  if (system.stack) facts.push(`Stack: ${system.stack}`);
  if (system.repository) facts.push(`Repo: ${system.repository}`);
  return facts.join(" | ");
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
  return joinLines([
    `### ${item.name}`,
    ...(item.type === "endpoint" ? [`- Protocol: ${endpointProtocol(item)}`] : []),
    ...itemFacts(item),
    ...renderRelations(relations.filter(({ from }) => from.item === item)),
    ...renderNotes(item.notes),
  ]);
}

function endpointProtocol(endpoint: Endpoint): string {
  return endpoint.protocol ?? "HTTP";
}

/** Everything but the protocol, which a relation can change. */
function itemFacts(item: Item): string[] {
  return item.type === "endpoint" ? endpointFacts(item) : componentFacts(item);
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

function renderNotes(notes: string[] = []): string[] {
  return notes.map((note) => renderText("Business note", note));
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
