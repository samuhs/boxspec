import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { applyOperations, type Operation, type Target } from "../core/index.js";
import { replaceFile } from "./replace-file.js";

/** What the diagram file had at one moment. */
export interface Snapshot {
  /** The file name, without the folder. */
  name: string;
  /** Its text, without the invisible mark that Windows editors may add at the start. */
  source: string;
  /** SHA-256 of the bytes of the file. */
  revision: string;
}

export type SaveResult =
  | { outcome: "saved"; snapshot: Snapshot; selected?: Target; summary?: string }
  /** The file is not the one that the change was made for. Nothing was written. */
  | { outcome: "conflict"; current: Snapshot }
  | { outcome: "refused"; messages: string[] };

const BYTE_ORDER_MARK = Buffer.from([0xef, 0xbb, 0xbf]);

export function readSnapshot(path: string): Snapshot {
  return snapshotOf(path, readFileSync(path));
}

/**
 * The only place that writes the diagram. Each change is read, compared and written without
 * a pause, so two of them that arrive together happen one after the other.
 */
export class DiagramFile {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** Does nothing if the file is no longer at `revision`. Throws if the disk does not allow it. */
  edit(revision: string, operations: Operation[]): SaveResult {
    const bytes = readFileSync(this.#path);
    const current = snapshotOf(this.#path, bytes);
    if (current.revision !== revision) return { outcome: "conflict", current };

    const result = applyOperations(current.source, operations);
    if (!result.ok) return { outcome: "refused", messages: result.messages };
    const { selected, summary } = result;
    const mark = bytes.subarray(0, 3).equals(BYTE_ORDER_MARK) ? [BYTE_ORDER_MARK] : [];
    return this.#write(bytes, Buffer.concat([...mark, Buffer.from(result.source)]), { selected, summary });
  }

  #write(before: Buffer, after: Buffer, details: { selected?: Target; summary?: string } = {}): SaveResult {
    if (!after.equals(before) && !replaceFile(this.#path, before, after)) {
      return { outcome: "conflict", current: readSnapshot(this.#path) };
    }
    return { outcome: "saved", snapshot: snapshotOf(this.#path, after), ...details };
  }
}

function snapshotOf(path: string, bytes: Buffer): Snapshot {
  return {
    name: basename(path),
    source: new TextDecoder().decode(bytes),
    revision: createHash("sha256").update(bytes).digest("hex"),
  };
}
