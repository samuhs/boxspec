import type { Component, Diagram, Endpoint, Field, Relation, System } from "./diagram.js";
import { fileName } from "./file-name.js";

export interface ExportFile {
  /** Relative to the export folder, with "/" as separator. */
  path: string;
  content: string;
}

const HEADER = '> Everything below is decided. Ask only about "Open decisions".';

/** One file per system and the overview; nothing when there are no systems. */
export function exportDiagram(diagram: Diagram): ExportFile[] {
  const systems = diagram.elements;
  const links = findLinks(diagram);
  if (systems.length === 0) return [];
  return [
    ...systems.map((system) => ({
      path: `systems/${fileName(system.name)}.md`,
      content: renderSystem(system, links),
    })),
    { path: "overview.md", content: renderOverview(diagram, links) },
  ];
}

function renderOverview(diagram: Diagram, links: Link[]): string {
  const contracts = links.filter(isContract);
  const facts = [
    ...(diagram.objective ? [renderText("Objective", diagram.objective)] : []),
    ...renderNotes(diagram.notes),
  ];
  const systems = diagram.elements.map((system) => `### ${system.name}\n${systemFacts(system)}`);
  return joinBlocks([
    `# ${diagram.name}\n${HEADER}`,
    joinLines(facts),
    renderSection("Systems", systems),
    joinLines(contracts.length ? ["## Relations", ...contracts.map((link) => `- ${linkTitle(link)}`)] : []),
    renderSection("Contracts", contracts.map(renderContract)),
  ]);
}

type Item = Endpoint | Component;

/** One end of a relation: a whole system, or an item inside it. */
interface End {
  system: System;
  item?: Item;
}

/** A relation with its two ends, instead of their ids. */
interface Link {
  relation: Relation;
  from: End;
  to: End;
}

function findLinks(diagram: Diagram): Link[] {
  const ends = new Map<string, End>();
  for (const system of diagram.elements) {
    ends.set(system.id, { system });
    for (const item of system.items ?? []) ends.set(item.id, { system, item });
  }
  // The validation has already rejected ids that do not exist.
  return (diagram.relations ?? []).map((relation) => ({
    relation,
    from: ends.get(relation.from)!,
    to: ends.get(relation.to)!,
  }));
}

function endName({ system, item }: End): string {
  return item ? `${system.name} ${item.name}` : system.name;
}

function linkTitle({ from, to }: Link): string {
  return `${endName(from)} -> ${endName(to)}`;
}

/** The same text wherever the contract appears. The protocol of the relation prevails over the endpoint's. */
function renderContract(link: Link): string {
  const { protocol, sync, timeout, onFailure, notes } = link.relation;
  const target = link.to.item;
  const usedProtocol = protocol ?? (target?.type === "endpoint" ? endpointProtocol(target) : undefined);
  return joinLines([
    `### ${linkTitle(link)}`,
    ...(usedProtocol ? [`- Protocol: ${usedProtocol}`] : []),
    ...(sync === undefined ? [] : [`- Mode: ${syncMode(sync)}`]),
    ...(timeout ? [`- Timeout: ${timeout}`] : []),
    ...(onFailure ? [`- On failure: ${onFailure}`] : []),
    ...renderNotes(notes),
    ...(target ? [...itemFacts(target), ...renderNotes(target.notes)] : []),
  ]);
}

function isContract({ from, to }: Link): boolean {
  return from.system !== to.system;
}

/** The relations that start at one element. Details between systems are left to the contract. */
function renderRelations(links: Link[]): string[] {
  if (links.length === 0) return [];
  const targets = links.map((link) => {
    const details = isContract(link) ? [] : relationDetails(link.relation);
    return details.length ? `${targetName(link)} (${details.join(", ")})` : targetName(link);
  });
  const internal = links.filter((link) => !isContract(link));
  return [
    `- Relations: ${targets.join("; ")}`,
    ...internal.flatMap((link) =>
      (link.relation.notes ?? []).map((note) => renderText(`Business note for ${targetName(link)}`, note)),
    ),
  ];
}

/** Without the system's name when the relation stays inside it. */
function targetName(link: Link): string {
  return isContract(link) ? endName(link.to) : (link.to.item ?? link.to.system).name;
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

function renderSystem(system: System, links: Link[]): string {
  const contracts = links.filter(
    (link) => isContract(link) && (link.from.system === system || link.to.system === system),
  );
  return joinBlocks([
    `# ${system.name}\n${HEADER}`,
    systemFacts(system),
    joinLines([
      ...renderRelations(links.filter(({ from }) => from.system === system && !from.item)),
      ...renderNotes(system.notes),
    ]),
    renderSection("Build", (system.items ?? []).map((item) => renderItem(item, links))),
    renderSection("Contracts", contracts.map(renderContract)),
  ]);
}

function systemFacts(system: System): string {
  const facts = ["Status: build"];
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

function renderItem(item: Item, links: Link[]): string {
  return joinLines([
    `### ${item.name}`,
    ...(item.type === "endpoint" ? [`- Protocol: ${endpointProtocol(item)}`] : []),
    ...itemFacts(item),
    ...renderRelations(links.filter(({ from }) => from.item === item)),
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
