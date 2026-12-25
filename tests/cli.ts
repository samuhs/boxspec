import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, onTestFinished } from "vitest";

/** The full path of a file or folder of this repository. */
export const inRepo = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
export const readInRepo = (path: string) => readFileSync(inRepo(path), "utf8");

export const main = inRepo("dist/cli/main.js");
/** The published example. Its `export/` has the expected files. */
export const ordersExample = inRepo("examples/orders");

/** Default export files of the example, without the optional agent-compact file. */
export function defaultOrdersExport(): Record<string, string> {
  const { "agent-compact.md": _, ...files } = filesIn(join(ordersExample, "export"));
  return files;
}

/** Runs the real CLI in its own process, from `cwd`. */
export function boxspec(cwd: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [main, ...args], { cwd, encoding: "utf8", timeout: 20_000 });
  return { status, stdout, stderr };
}

/** A temporary folder, removed when the test ends. */
export function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "boxspec-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export function ordersFolder(): string {
  const folder = tempFolder();
  cpSync(join(ordersExample, "orders.boxspec.json"), join(folder, "orders.boxspec.json"));
  return folder;
}

export function writeDiagram(folder: string, diagram: unknown, name = "test.boxspec.json"): void {
  writeFileSync(join(folder, name), typeof diagram === "string" ? diagram : JSON.stringify(diagram, null, 2));
}

/** The line that opens every exported Markdown file. */
export const header = '> Everything below is decided. Ask only about "Open decisions".';

/** Exports a diagram that must be valid and returns the Markdown files, by path inside `export/`. */
export function exportedFiles(diagram: object): Record<string, string> {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  expect(boxspec(folder, "export", "test.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  return Object.fromEntries(Object.entries(filesIn(join(folder, "export"))).filter(([path]) => path.endsWith(".md")));
}

/** The exported files without their open decisions, for tests about what is decided. */
export function decidedFiles(diagram: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(exportedFiles(diagram)).map(([path, content]) => [path, content.split("\n## Open decisions\n")[0]!]),
  );
}

/** Every file under `folder`, by relative path. */
export function filesIn(folder: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((path) => statSync(join(folder, path)).isFile())
      .sort()
      .map((path) => [path, readFileSync(join(folder, path), "utf8")]),
  );
}

/** The errors shown by the CLI, one per line, without the position. */
export function errorLines(stderr: string): string[] {
  return stderr
    .split("\n\n")[0]!
    .split("\n")
    .map((error) => error.replace(/^\S+ /, ""));
}

/** The block that starts with `heading`, up to the next heading. */
export function block(content: string | undefined, heading: string): string | undefined {
  return content?.split(/\n+(?=##+ )/).find((part) => part.split("\n")[0] === heading)?.trimEnd();
}
