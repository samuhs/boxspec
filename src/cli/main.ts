#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  exportDiagram,
  INTEGRATION_FILE,
  listOpenDecisions,
  OVERVIEW_FILE,
  parseDiagram,
  renderOpenDecisions,
  SYSTEMS_FOLDER,
  type Diagram,
  type Problem,
} from "../core/index.js";

const USAGE = "Usage:\n  boxspec validate <diagram>\n  boxspec export <diagram>";

/** In the export folder, says which diagram the export came from. */
const SOURCE_FILE = "boxspec-source.json";

/** A failure explained to the user, without a stack trace. */
class CliError extends Error {}

function run(args: string[]): void {
  const [command, path] = args;
  if (args.length !== 2 || !path || (command !== "validate" && command !== "export")) throw new CliError(USAGE);

  const result = parseDiagram(read(path));
  if (!result.ok) {
    const outcome = command === "export" ? " Nothing was exported." : "";
    throw new CliError(`${describeProblems(path, result.problems)}${outcome}`);
  }

  if (command === "validate") console.log(describeValid(path, result.diagram));
  else writeExport(result.diagram, path);
}

function read(path: string): string {
  try {
    return readText(path);
  } catch (error) {
    throw new CliError(`Cannot read ${path}: ${describeFileError(error)}`);
  }
}

function readText(path: string): string {
  return readFileSync(path, "utf8").replace(/^\uFEFF/, ""); // Windows editors may add this invisible mark.
}

function writeExport(diagram: Diagram, diagramPath: string): void {
  const parent = dirname(diagramPath);
  const folder = join(parent, "export");
  const diagramFile = nameOnDisk(parent, basename(diagramPath));
  const source = readSource(folder, diagramFile);
  // The second comparison accepts a rename that only changed upper and lower case.
  if (source !== undefined && source !== diagramFile && nameOnDisk(parent, source) !== diagramFile) {
    throw new CliError(describeOtherDiagram(folder, source, diagramFile));
  }

  const files = exportDiagram(diagram);
  if (files.length === 0) console.log("The diagram has no systems. Nothing was exported.");
  if (files.length > 0 && source !== diagramFile) {
    // Before the other files, so that an export interrupted halfway already has its source.
    writeFile(join(folder, SOURCE_FILE), `${JSON.stringify({ diagram: diagramFile }, null, 2)}\n`);
  }
  for (const file of files) writeFile(join(folder, file.path), file.content);
  for (const path of leftovers(folder, files.map((file) => join(folder, file.path)))) {
    console.error(
      `Warning: ${path} is not part of this export and was kept as it was. Delete it if you no longer need it.`,
    );
  }
}

function writeFile(target: string, content: string): void {
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  } catch (error) {
    throw new CliError(`Cannot write ${target}: ${describeFileError(error)}`);
  }
  console.log(`Wrote ${target}`);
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
  try {
    const candidates = [
      join(folder, OVERVIEW_FILE),
      join(folder, INTEGRATION_FILE),
      ...(existsSync(systems) ? readdirSync(systems) : [])
        .filter((name) => name.endsWith(".md"))
        .sort()
        .map((name) => join(systems, name)),
    ].filter((path) => existsSync(path));
    // By file identity, because a disk may keep the old casing of a name that was just written.
    const current = new Set(written.map((path) => fileIdentity(path)));
    return candidates.filter((path) => !current.has(fileIdentity(path)));
  } catch (error) {
    throw new CliError(`Cannot look for old files in ${folder}: ${describeFileError(error)}`);
  }
}

function fileIdentity(path: string, stat = statSync): string {
  const { dev, ino } = stat(path, { bigint: true });
  return `${dev}:${ino}`;
}

function describeValid(path: string, diagram: Diagram): string {
  const decisions = listOpenDecisions(diagram);
  const valid = `${path} is valid.`;
  if (decisions.length === 0) return valid;
  const count = decisions.length === 1 ? "1 open decision" : `${decisions.length} open decisions`;
  return `${valid}\n\n${count}:\n${renderOpenDecisions(decisions)}`;
}

function describeProblems(path: string, problems: Problem[]): string {
  const lines = problems.map(
    (problem) =>
      `${path}:${problem.line}:${problem.column} ${problem.path && `${problem.path}: `}${problem.message}`,
  );
  const count = problems.length === 1 ? "1 error" : `${problems.length} errors`;
  return `${lines.join("\n")}\n\n${count} found.`;
}

function describeFileError(error: unknown): string {
  const code = errorCode(error);
  if (code === "ENOENT") return "the file does not exist. Check the path.";
  if (code === "EISDIR") return "it is a folder. Pass the path of a file.";
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

try {
  run(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CliError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
