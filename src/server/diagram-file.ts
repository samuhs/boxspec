import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

/** What the diagram file had at one moment. */
export interface Snapshot {
  /** The file name, without the folder. */
  name: string;
  /** Its text, without the invisible mark that Windows editors may add at the start. */
  source: string;
  /** SHA-256 of the bytes of the file. */
  revision: string;
}

export function readSnapshot(path: string): Snapshot {
  const bytes = readFileSync(path);
  return {
    name: basename(path),
    source: new TextDecoder().decode(bytes),
    revision: createHash("sha256").update(bytes).digest("hex"),
  };
}
