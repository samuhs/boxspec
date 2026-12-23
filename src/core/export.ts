import type { Component, Diagram, Endpoint, Field, System } from "./diagram.js";
import { fileName } from "./file-name.js";

export interface ExportFile {
  /** Relative to the export folder, with "/" as separator. */
  path: string;
  content: string;
}

export function exportDiagram(diagram: Diagram): ExportFile[] {
  return diagram.elements.map((system) => ({
    path: `systems/${fileName(system.name)}.md`,
    content: renderSystem(system),
  }));
}

function renderSystem(system: System): string {
  const facts = ["Status: build"];
  if (system.stack) facts.push(`Stack: ${system.stack}`);
  if (system.repository) facts.push(`Repo: ${system.repository}`);

  const blocks = [
    `# ${system.name}\n> Everything below is decided. Ask only about "Open decisions".`,
    facts.join(" | "),
  ];
  if (system.notes?.length) blocks.push(joinLines(renderNotes(system.notes)));
  if (system.items?.length) blocks.push(`## Build\n${system.items.map(renderItem).join("\n\n")}`);
  return `${blocks.join("\n\n")}\n`;
}

function renderItem(item: Endpoint | Component): string {
  const facts = item.type === "endpoint" ? endpointFacts(item) : componentFacts(item);
  return joinLines([`### ${item.name}`, ...facts, ...renderNotes(item.notes)]);
}

function endpointFacts(endpoint: Endpoint): string[] {
  return [
    `- Protocol: ${endpoint.protocol ?? "HTTP"}`,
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
