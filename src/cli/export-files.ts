import { existsSync, lstatSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  AGENT_COMPACT_FILE,
  exportAgentCompact,
  exportDiagram,
  INTEGRATION_FILE,
  OVERVIEW_FILE,
  SYSTEMS_FOLDER,
  TO_DOC_FILE,
  EXPERIMENT_PIPELINE_FILE,
  type Diagram,
} from "../core/index.js";

export type ExportFormat = "default" | "agent-compact";
import { describeFileError, errorCode } from "../file-error.js";
import { CliError } from "./cli-error.js";
import { readText } from "./read-text.js";

/** In the export folder, says which diagram the export came from. */
const SOURCE_FILE = "boxspec-source.json";

export interface ExportResult {
  /** The path of each file, in the order they were written. */
  written: string[];
  /** One for each file of an earlier export that is not in this one. All of them are kept. */
  warnings: string[];
}

/** The disk stopped an export that was already allowed to write. */
export class InterruptedExport extends CliError {
  constructor(
    /** What could not be done, such as "Cannot write export/overview.md". */
    readonly step: string,
    override readonly cause: unknown,
    /** What was already written. */
    readonly written: string[],
  ) {
    super(`${step}: ${describeFileError(cause)}`);
  }
}

/** The folder where the export of a diagram goes. */
export function exportFolder(diagramPath: string): string {
  return join(dirname(diagramPath), "export");
}

/** Writes the export beside its diagram. Throws a `CliError`, and changes nothing, if the folder is of another one. */
export function writeExport(diagram: Diagram, diagramPath: string, format: ExportFormat = "default"): ExportResult {
  const parent = dirname(diagramPath);
  const folder = exportFolder(diagramPath);
  const diagramFile = nameOnDisk(parent, basename(diagramPath));
  const source = readSource(folder, diagramFile);
  // The second comparison accepts a rename that only changed upper and lower case.
  if (source !== undefined && source !== diagramFile && nameOnDisk(parent, source) !== diagramFile) {
    throw new CliError(describeOtherDiagram(folder, source, diagramFile));
  }

  const written: string[] = [];
  const write = (target: string, content: string) => {
    try {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    } catch (error) {
      throw new InterruptedExport(`Cannot write ${target}`, error, written);
    }
    written.push(target);
  };
  const files = format === "agent-compact" ? exportAgentCompact(diagram) : exportDiagram(diagram);
  if (files.length > 0 && source !== diagramFile) {
    // Before the other files, so that an export interrupted halfway already has its source.
    write(join(folder, SOURCE_FILE), `${JSON.stringify({ diagram: diagramFile }, null, 2)}\n`);
  }
  for (const file of files) write(join(folder, file.path), file.content);
  try {
    const warnings = leftovers(folder, written).map(
      (path) => `${path} is not part of this export and was kept as it was. Delete it if you no longer need it.`,
    );
    return { written, warnings };
  } catch (error) {
    throw new InterruptedExport(`Cannot look for old files in ${folder}`, error, written);
  }
}

/**
 * The name that a file has in its folder, with composed accents. A disk may also find it by
 * a name with other casing or another form of accents: neither can change the export.
 */
function nameOnDisk(folder: string, name: string): string {
  return findOnDisk(folder, name).normalize("NFC");
}

function findOnDisk(folder: string, name: string): string {
  try {
    const names = readdirSync(folder);
    if (names.includes(name)) return name;
    const identity = (entry: string) => fileIdentity(join(folder, entry), lstatSync); // A link is not its target.
    const wanted = identity(name);
    return names.find((entry) => identity(entry) === wanted) ?? name;
  } catch {
    return name; // Not on disk, or in a folder that cannot be listed.
  }
}

/** The file name of the diagram that `folder` was exported from; undefined if the export does not say. */
function readSource(folder: string, diagramFile: string): string | undefined {
  const path = join(folder, SOURCE_FILE);
  let content: string;
  try {
    content = readText(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw new CliError(describeUnknownSource(folder, `cannot be read (${code ?? error}).`, diagramFile));
  }
  const source = parseSource(content);
  if (source === undefined) {
    throw new CliError(describeUnknownSource(folder, "does not have the file name of a diagram.", diagramFile));
  }
  return source;
}

function parseSource(content: string): string | undefined {
  try {
    const source: unknown = JSON.parse(content)?.diagram;
    return typeof source === "string" && source !== "" && source === basename(source) ? source : undefined;
  } catch {
    return undefined;
  }
}

function describeUnknownSource(folder: string, reason: string, diagramFile: string): string {
  const path = join(folder, SOURCE_FILE);
  const name = JSON.stringify(diagramFile);
  return [
    `Cannot tell which diagram ${folder} belongs to: ${path} ${reason} Nothing was exported.`,
    "",
    `- If ${folder} belongs to ${name}, rename or delete ${path} and export again.`,
    `- Otherwise, move ${name} to a folder of its own and export it there.`,
  ].join("\n");
}

function describeOtherDiagram(folder: string, source: string, diagramFile: string): string {
  const [first, second] = [JSON.stringify(source), JSON.stringify(diagramFile)];
  return [
    `${folder} belongs to another diagram, ${first}. Exporting ${second} could overwrite its files. Nothing was exported.`,
    "",
    `- If both diagrams are in use, move ${second} to a folder of its own and export it there.`,
    `- If ${first} was renamed or is no longer used, delete ${join(folder, SOURCE_FILE)} and export again.`,
  ].join("\n");
}

/** Markdown files of an earlier export that this one did not write. */
function leftovers(folder: string, written: string[]): string[] {
  const systems = join(folder, SYSTEMS_FOLDER);
  const candidates = [
    join(folder, OVERVIEW_FILE),
    join(folder, INTEGRATION_FILE),
    join(folder, AGENT_COMPACT_FILE),
    join(folder, TO_DOC_FILE),
    join(folder, EXPERIMENT_PIPELINE_FILE),
    ...(existsSync(systems) ? readdirSync(systems) : [])
      .filter((name) => name.endsWith(".md"))
      .sort()
      .map((name) => join(systems, name)),
  ].filter((path) => existsSync(path));
  // By file identity, because a disk may keep the old casing of a name that was just written.
  const current = new Set(written.map((path) => fileIdentity(path)));
  return candidates.filter((path) => !current.has(fileIdentity(path)));
}

function fileIdentity(path: string, stat = statSync): string {
  const { dev, ino } = stat(path, { bigint: true });
  return `${dev}:${ino}`;
}
