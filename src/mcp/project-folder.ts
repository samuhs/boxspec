import { lstatSync, mkdirSync, readdirSync, realpathSync, writeFileSync, type Dirent } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { exportFolder } from "../cli/export-files.js";
import { errorCode } from "../file-error.js";
import { isDiagramName, isFile } from "../server/browse.js";

/** Why the agent cannot have what it asked for, in words for it. */
export class Refusal extends Error {}

/** Enough for any project. More than this is probably the whole disk. */
const MOST_FOLDERS = 20_000;
const MOST_DIAGRAMS = 200;
/** They have code of others, or what a build made. */
const SKIPPED = new Set(["node_modules", "dist", "build", "target", "vendor", "venv", "__pycache__"]);

/**
 * The folder where the client started the server. The agent only reaches the diagrams in it and their exports. Each
 * path is judged by where it really leads, after the links.
 */
export class ProjectFolder {
  readonly #root: string;

  constructor(folder: string) {
    this.#root = realpathSync(folder);
  }

  /** The real path of a diagram that is there. */
  find(path: string): string {
    const full = this.#named(path);
    let real: string;
    try {
      real = realpathSync(full);
    } catch {
      throw new Refusal(`There is no diagram at ${path}. list_diagrams says which ones there are.`);
    }
    this.#mustHave(real, path);
    if (!isDiagramName(real) || !isFile(real)) throw new Refusal(`${path} is not a diagram file.`);
    return real;
  }

  /** Creates a file that was not there, with its folder, and gives its real path. */
  create(path: string, content: string): string {
    const full = this.#named(path);
    const folder = dirname(full);
    this.#mustHave(this.#realStart(folder, path), path);
    mkdirSync(folder, { recursive: true });
    const real = join(realpathSync(folder), basename(full));
    this.#mustHave(real, path);
    try {
      writeFileSync(real, content, { flag: "wx" }); // Never over a file or through a link.
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      throw new Refusal(`${path} already exists, and nothing was changed. Read it and edit it, or choose another path.`);
    }
    return real;
  }

  /** An export writes over the files of the last one, so none of them may be a link to somewhere else. */
  checkExport(diagram: string): void {
    const check = (path: string) => {
      let entries: Dirent[];
      try {
        this.#mustHave(realpathSync(path), this.shown(path));
        entries = readdirSync(path, { withFileTypes: true });
      } catch (error) {
        if (error instanceof Refusal || errorCode(error) !== "ENOENT" || isThere(path)) throw error;
        return; // The export creates it.
      }
      for (const entry of entries) {
        const inside = join(path, entry.name);
        if (entry.isSymbolicLink()) throw new Refusal(`${this.shown(inside)} is a link, and an export could write through it. Nothing was exported.`);
        if (entry.isDirectory()) check(inside);
      }
    };
    check(exportFolder(diagram));
  }

  /** The diagrams, without following links. `isWhole` says whether there may be more. */
  list(): { paths: string[]; isWhole: boolean } {
    const paths: string[] = [];
    const folders = [this.#root];
    let count = 0;
    for (let folder = folders.shift(); folder !== undefined; folder = folders.shift()) {
      if (++count > MOST_FOLDERS || paths.length >= MOST_DIAGRAMS) return { paths: paths.sort(), isWhole: false };
      let entries: Dirent[];
      try {
        entries = readdirSync(folder, { withFileTypes: true });
      } catch {
        continue; // The disk does not let it be read.
      }
      for (const entry of entries) {
        const path = join(folder, entry.name);
        if (entry.isDirectory() && !entry.name.startsWith(".") && !SKIPPED.has(entry.name)) folders.push(path);
        else if (entry.isFile() && isDiagramName(entry.name)) paths.push(this.shown(path));
      }
    }
    return { paths: paths.sort(), isWhole: true };
  }

  /** From the folder of the project, with "/" in every system. */
  shown(path: string): string {
    return relative(this.#root, path).split(sep).join("/");
  }

  #named(path: string): string {
    if (!isDiagramName(path)) throw new Refusal(`The name of a diagram file ends in ".boxspec.json", and ${JSON.stringify(path)} does not.`);
    return resolve(this.#root, path);
  }

  /** Where the part of a path that is already there leads. */
  #realStart(folder: string, asked: string): string {
    let start = folder;
    while (!isThere(start) && dirname(start) !== start) start = dirname(start);
    try {
      return realpathSync(start);
    } catch {
      throw new Refusal(`${asked} goes through a link that leads nowhere.`);
    }
  }

  #mustHave(real: string, asked: string): void {
    const inside = relative(this.#root, real);
    if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      throw new Refusal(`${asked} is outside the folder of the project, ${this.#root}. Only what is in it can be used.`);
    }
  }
}

/** Also for a link that leads nowhere. */
function isThere(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}
