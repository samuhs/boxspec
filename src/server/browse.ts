import { readdirSync, statSync, type Dirent } from "node:fs";
import { basename, dirname, join } from "node:path";
import { errorCode } from "../file-error.js";
import { recentPaths } from "./recent.js";

/** A folder or a diagram that can be chosen, with its full path. */
export interface Choice {
  name: string;
  path: string;
}

/** What the author can choose from: one folder, and the last diagrams. Never the content of a file. */
export interface Listing {
  folder: string;
  /** Undefined at the top of the disk. */
  parent?: string;
  folders: Choice[];
  /** Only diagrams. */
  files: Choice[];
  recent: Choice[];
  /** The diagram that asks, which is already open. */
  current: string;
}

export const isDiagramName = (path: string) => /\.boxspec\.json$/i.test(path);

/** Throws if the disk does not let the folder be read. */
export function listFolder(folder: string, current: string): Listing {
  const entries = readdirSync(folder, { withFileTypes: true }).filter(({ name }) => !name.startsWith("."));
  const choices = (isWanted: (entry: Dirent) => boolean): Choice[] =>
    entries
      .filter(isWanted)
      .map(({ name }) => ({ name, path: join(folder, name) }))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const parent = dirname(folder);
  return {
    folder,
    ...(parent !== folder && { parent }),
    folders: choices((entry) => isA(entry, folder, "isDirectory")),
    files: choices((entry) => isDiagramName(entry.name) && isA(entry, folder, "isFile")),
    recent: recentPaths()
      .filter((path) => path !== current && isFile(path))
      .map((path) => ({ name: basename(path), path })),
    current,
  };
}

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function describeFolderError(error: unknown): string {
  const code = errorCode(error);
  if (code === "ENOENT" || code === "ENOTDIR") return "it is not there any more.";
  if (code === "EACCES" || code === "EPERM") return "this computer does not allow it.";
  return error instanceof Error ? error.message : String(error);
}

/** Follows a link, which may lead nowhere. */
function isA(entry: Dirent, folder: string, kind: "isDirectory" | "isFile"): boolean {
  if (!entry.isSymbolicLink()) return entry[kind]();
  try {
    return statSync(join(folder, entry.name))[kind]();
  } catch {
    return false;
  }
}
