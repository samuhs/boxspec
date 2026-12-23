#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  exportDiagram,
  listOpenDecisions,
  OVERVIEW_FILE,
  parseDiagram,
  renderOpenDecisions,
  SYSTEMS_FOLDER,
  type Diagram,
  type Problem,
} from "../core/index.js";

const USAGE = "Usage:\n  boxspec validate <diagram>\n  boxspec export <diagram>";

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
  else writeExport(result.diagram, join(dirname(path), "export"));
}

function read(path: string): string {
  try {
    return readFileSync(path, "utf8").replace(/^\uFEFF/, ""); // Windows editors may add this invisible mark.
  } catch (error) {
    throw new CliError(`Cannot read ${path}: ${describeFileError(error)}`);
  }
}

function writeExport(diagram: Diagram, folder: string): void {
  const files = exportDiagram(diagram);
  if (files.length === 0) console.log("The diagram has no systems. Nothing was exported.");
  for (const file of files) {
    const target = join(folder, file.path);
    try {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, file.content);
    } catch (error) {
      throw new CliError(`Cannot write ${target}: ${describeFileError(error)}`);
    }
    console.log(`Wrote ${target}`);
  }
  for (const path of leftovers(folder, files.map((file) => join(folder, file.path)))) {
    console.error(
      `Warning: ${path} is not part of this export and was kept as it was. Delete it if you no longer need it.`,
    );
  }
}

/** Markdown files of an earlier export that this one did not write. */
function leftovers(folder: string, written: string[]): string[] {
  const systems = join(folder, SYSTEMS_FOLDER);
  try {
    const candidates = [
      join(folder, OVERVIEW_FILE),
      ...(existsSync(systems) ? readdirSync(systems) : [])
        .filter((name) => name.endsWith(".md"))
        .sort()
        .map((name) => join(systems, name)),
    ].filter((path) => existsSync(path));
    // By file identity, because a disk may keep the old casing of a name that was just written.
    const current = new Set(written.map(fileIdentity));
    return candidates.filter((path) => !current.has(fileIdentity(path)));
  } catch (error) {
    throw new CliError(`Cannot look for old files in ${folder}: ${describeFileError(error)}`);
  }
}

function fileIdentity(path: string): string {
  const { dev, ino } = statSync(path, { bigint: true });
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
  if (error instanceof Error && "code" in error) {
    if (error.code === "ENOENT") return "the file does not exist. Check the path.";
    if (error.code === "EISDIR") return "it is a folder. Pass the path of a file.";
  }
  return error instanceof Error ? error.message : String(error);
}

try {
  run(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CliError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
