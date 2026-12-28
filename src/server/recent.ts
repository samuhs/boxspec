import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

const MOST = 10;

/** Outside every project, because it is about the author and not about a diagram. */
const listPath = () => join(process.env.BOXSPEC_HOME || join(homedir(), ".boxspec"), "recent.json");

/** The full paths of the last diagrams opened, the newest first. Some may not be there any more. */
export function recentPaths(): string[] {
  try {
    const paths: unknown = JSON.parse(readFileSync(listPath(), "utf8"));
    if (!Array.isArray(paths)) return [];
    return paths.filter((path): path is string => typeof path === "string" && isAbsolute(path)).slice(0, MOST);
  } catch {
    return []; // There is no list yet, or it is damaged. It is only a help.
  }
}

/** Puts a diagram first in the list. A list that cannot be written stops nothing. */
export function remember(path: string): void {
  const paths = [path, ...recentPaths().filter((other) => other !== path)].slice(0, MOST);
  try {
    mkdirSync(dirname(listPath()), { recursive: true });
    writeFileSync(listPath(), JSON.stringify(paths, null, 2));
  } catch {
    // Then it is not remembered.
  }
}
