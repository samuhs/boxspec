#!/usr/bin/env node
import { isEmpty, listOpenDecisions, listStyleWarnings, parseDiagram, renderOpenDecisions, type Diagram, type Problem } from "../core/index.js";
import { describeFileError } from "../file-error.js";
import { CliError } from "./cli-error.js";
import { InterruptedExport, writeExport } from "./export-files.js";
import { open } from "./open.js";
import { readText } from "./read-text.js";

const USAGE =
  "Usage:\n  boxspec validate <diagram>\n  boxspec export <diagram>\n  boxspec export <diagram> --format agent-compact\n  boxspec open <diagram>\n  boxspec mcp";

async function run(args: string[]): Promise<void> {
  if (args.length === 1 && args[0] === "mcp") {
    const { serveMcp } = await import("./mcp.js"); // Only this command waits for all that it needs.
    return serveMcp();
  }
  const parsed = parseArgs(args);
  if (parsed.command === "open") {
    // Not a file to create: whoever writes an option, such as "--help", wants to know how to use it.
    if (parsed.path.startsWith("-")) throw new CliError(USAGE);
    return open(parsed.path);
  }

  const result = parseDiagram(read(parsed.path));
  if (!result.ok) {
    const outcome = parsed.command === "export" ? " Nothing was exported." : "";
    throw new CliError(`${describeProblems(parsed.path, result.problems)}${outcome}`);
  }

  if (parsed.command === "validate") {
    console.log(describeValid(parsed.path, result.diagram));
    for (const warning of listStyleWarnings(result.diagram)) console.error(`Warning: ${warning}`);
  } else exportFiles(result.diagram, parsed.path, parsed.format);
}

function read(path: string): string {
  try {
    return readText(path);
  } catch (error) {
    throw new CliError(`Cannot read ${path}: ${describeFileError(error)}`);
  }
}

function parseArgs(args: string[]): { command: string; path: string; format: "default" | "agent-compact" } {
  const [command, ...rest] = args;
  if (!command || !["validate", "export", "open"].includes(command)) throw new CliError(USAGE);
  let format: "default" | "agent-compact" = "default";
  let path: string | undefined;
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index]!;
    if (command === "export" && arg === "--format") {
      const value = rest[++index];
      if (value !== "agent-compact") throw new CliError(USAGE);
      format = "agent-compact";
      continue;
    }
    if (!path && !arg.startsWith("-")) {
      path = arg;
      continue;
    }
    throw new CliError(USAGE);
  }
  if (!path) throw new CliError(USAGE);
  if (command !== "export" && format !== "default") throw new CliError(USAGE);
  return { command, path, format };
}

function exportFiles(diagram: Diagram, path: string, format: "default" | "agent-compact"): void {
  const report = (written: string[]) => {
    if (isEmpty(diagram)) console.log("The diagram has no systems. Nothing was exported.");
    for (const target of written) console.log(`Wrote ${target}`);
  };
  try {
    const { written, warnings } = writeExport(diagram, path, format);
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
