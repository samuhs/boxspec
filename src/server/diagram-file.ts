import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { exportFolder, writeExport, type ExportResult } from "../cli/export-files.js";
import { applyOperations, parseDiagram, type CreatedTarget, type Operation, type Target } from "../core/index.js";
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
  | { outcome: "saved"; snapshot: Snapshot; created?: CreatedTarget[]; selected?: Target; summary?: string }
  /** The file is not the one that the change was made for. Nothing was written. */
  | { outcome: "conflict"; current: Snapshot }
  | { outcome: "refused"; messages: string[] };

export type ExportOutcome =
  /** `folder` is the full path of where the files are. */
  | ({ outcome: "exported"; folder: string } & ExportResult)
  | Exclude<SaveResult, { outcome: "saved" }>;

const BYTE_ORDER_MARK = Buffer.from([0xef, 0xbb, 0xbf]);

const NOT_UTF8 =
  "The file is not saved as UTF-8, so changing it here would damage some letters. Save it as UTF-8 first.";

export function readSnapshot(path: string): Snapshot {
  return snapshotOf(path, readFileSync(path));
}

/**
 * The only place that writes the diagram. Each change is read, compared and written without
 * a pause, so two of them that arrive together happen one after the other.
 */
export class DiagramFile {
  readonly #path: string;
  /** What the file had before each change of this session, byte by byte, and after each one undone. */
  #undo: Buffer[] = [];
  #redo: Buffer[] = [];
  /** The file as this session last saw it without an error. If it is not like this any more, someone else changed it. */
  #last: Buffer | undefined;
  /** The last undo or redo, for a page that did not hear of it and asks again. */
  #lastTravel: { name: string; from: string; to: string } | undefined;

  constructor(path: string) {
    this.#path = path;
  }

  /** Also keeps what someone else changed since the last time, for the author to undo it. */
  read(): Snapshot {
    const bytes = readFileSync(this.#path);
    this.#see(bytes);
    return snapshotOf(this.#path, bytes);
  }

  // These do nothing if the file is no longer at `revision`, and throw if the disk does not allow them.

  edit(revision: string, operations: Operation[]): SaveResult {
    return this.#change(revision, ({ source }, bytes) => {
      const mark = bytes.subarray(0, 3).equals(BYTE_ORDER_MARK) ? [BYTE_ORDER_MARK] : [];
      const encode = (text: string) => Buffer.concat([...mark, Buffer.from(text)]);
      if (!encode(source).equals(bytes)) return { outcome: "refused", messages: [NOT_UTF8] };
      const result = applyOperations(source, operations);
      if (!result.ok) return { outcome: "refused", messages: result.messages };
      const after = encode(result.source);
      const isChanged = !after.equals(bytes);
      const saved = this.#write(bytes, after);
      if (saved.outcome !== "saved") return saved;
      if (isChanged) {
        this.#undo.push(bytes);
        this.#redo = [];
      }
      return { ...saved, created: result.created, selected: result.selected, summary: result.summary };
    });
  }

  undo(revision: string): SaveResult {
    return this.#travel(revision, this.#undo, this.#redo, "undo");
  }

  redo(revision: string): SaveResult {
    return this.#travel(revision, this.#redo, this.#undo, "redo");
  }

  /** Reads and writes without a pause too, so it never has half of a change. Throws what `writeExport` does. */
  export(revision: string): ExportOutcome {
    const current = readSnapshot(this.#path);
    if (current.revision !== revision) return { outcome: "conflict", current };
    const parsed = parseDiagram(current.source);
    if (!parsed.ok) {
      return { outcome: "refused", messages: parsed.problems.map(({ line, message }) => `Line ${line}: ${message}`) };
    }
    const folder = resolve(exportFolder(this.#path));
    return { outcome: "exported", folder, ...writeExport(parsed.diagram, this.#path) };
  }

  #change(revision: string, change: (current: Snapshot, bytes: Buffer) => SaveResult): SaveResult {
    const bytes = readFileSync(this.#path);
    const current = snapshotOf(this.#path, bytes);
    this.#see(bytes);
    return current.revision === revision ? change(current, bytes) : { outcome: "conflict", current };
  }

  /** What someone else changed is one more step of the history. */
  #see(bytes: Buffer): void {
    if (this.#last?.equals(bytes)) return;
    // With an error, it may be half of what another program is writing. Nobody wants to go back to that.
    if (!isDiagram(bytes)) return;
    if (this.#last) {
      this.#undo.push(this.#last);
      this.#redo = [];
    }
    this.#last = bytes;
  }

  #travel(revision: string, from: Buffer[], to: Buffer[], name: "undo" | "redo"): SaveResult {
    const result = this.#change(revision, (_, bytes) => {
      if (!isDiagram(bytes)) return { outcome: "refused", messages: [`The file has an error, so there is nothing to ${name}.`] };
      const wanted = from.at(-1);
      if (!wanted) return { outcome: "refused", messages: [`There is nothing to ${name}.`] };
      const saved = this.#write(bytes, wanted);
      if (saved.outcome === "saved") {
        from.pop();
        to.push(bytes);
        this.#lastTravel = { name, from: revision, to: saved.snapshot.revision };
      }
      return saved;
    });
    const { from: before, to: after, name: done } = this.#lastTravel ?? {};
    const isDone = result.outcome === "conflict" && done === name && before === revision && after === result.current.revision;
    return isDone ? { outcome: "saved", snapshot: result.current } : result;
  }

  #write(before: Buffer, after: Buffer): SaveResult {
    if (!after.equals(before) && !replaceFile(this.#path, before, after)) {
      return { outcome: "conflict", current: readSnapshot(this.#path) };
    }
    this.#last = after;
    return { outcome: "saved", snapshot: snapshotOf(this.#path, after) };
  }
}

function isDiagram(bytes: Buffer): boolean {
  return parseDiagram(new TextDecoder().decode(bytes)).ok;
}

function snapshotOf(path: string, bytes: Buffer): Snapshot {
  return {
    name: basename(path),
    source: new TextDecoder().decode(bytes),
    revision: createHash("sha256").update(bytes).digest("hex"),
  };
}
