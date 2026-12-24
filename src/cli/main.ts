#!/usr/bin/env node
import { isEmpty, listOpenDecisions, listStyleWarnings, parseDiagram, renderOpenDecisions, type Diagram, type Problem } from "../core/index.js";
import { describeFileError } from "../file-error.js";
import { CliError } from "./cli-error.js";
import { InterruptedExport, writeExport } from "./export-files.js";
import { open } from "./open.js";
import { readText } from "./read-text.js";

const USAGE = "Usage:\n  boxspec validate <diagram>\n  boxspec export <diagram>\n  boxspec open <diagram>";

async function run(args: string[]): Promise<void> {
  const [command, path] = args;
  if (args.length !== 2 || !path || !["validate", "export", "open"].includes(command!)) throw new CliError(USAGE);
  if (command === "open") {
    // Not a file to create: whoever writes an option, such as "--help", wants to know how to use it.
    if (path.startsWith("-")) throw new CliError(USAGE);
    return open(path);
  }

  const result = parseDiagram(read(path));
  if (!result.ok) {
    const outcome = command === "export" ? " Nothing was exported." : "";
    throw new CliError(`${describeProblems(path, result.problems)}${outcome}`);
  }

  if (command === "validate") {
    console.log(describeValid(path, result.diagram));
    for (const warning of listStyleWarnings(result.diagram)) console.error(`Warning: ${warning}`);
  } else exportFiles(result.diagram, path);
}

function read(path: string): string {
  try {
    return readText(path);
  } catch (error) {
    throw new CliError(`Cannot read ${path}: ${describeFileError(error)}`);
  }
}

function exportFiles(diagram: Diagram, path: string): void {
  const report = (written: string[]) => {
    if (isEmpty(diagram)) console.log("The diagram has no systems. Nothing was exported.");
    for (const target of written) console.log(`Wrote ${target}`);
  };
  try {
    const { written, warnings } = writeExport(diagram, path);
    report(written);
    for (const warning of warnings) console.error(`Warning: ${warning}`);
  } catch (error) {
    if (error instanceof InterruptedExport) report(error.written);
    throw error;
  }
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

try {
  await run(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CliError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
