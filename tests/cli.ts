import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";

const main = fileURLToPath(new URL("../dist/cli/main.js", import.meta.url));
export const ordersFixture = fileURLToPath(new URL("./fixtures/orders/", import.meta.url));

/** Runs the real CLI in its own process, from `cwd`. */
export function boxspec(cwd: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [main, ...args], { cwd, encoding: "utf8" });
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
  cpSync(join(ordersFixture, "orders.boxspec.json"), join(folder, "orders.boxspec.json"));
  return folder;
}

export function writeDiagram(folder: string, diagram: unknown, name = "test.boxspec.json"): void {
  writeFileSync(join(folder, name), typeof diagram === "string" ? diagram : JSON.stringify(diagram, null, 2));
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
