import type { Operation } from "../core/index.js";
import type { Snapshot } from "../server/diagram-file.js";

/** The server only answers to whoever has the token, which is in the address of the page. */
const token = () => location.hash.slice(1);

export async function loadDiagram(): Promise<Snapshot> {
  const { status, body } = await call("/api/diagram");
  if (status !== 200) throw new Error(body.message);
  return body;
}

export type Answer = { outcome: "saved"; snapshot: Snapshot } | NotDone;

type NotDone =
  /** The file changed outside this page, and nothing was written. */
  | { outcome: "conflict"; current: Snapshot }
  /** The diagram does not accept the change. */
  | { outcome: "refused"; messages: string[] }
  /** The change may be fine, but it could not be written. */
  | { outcome: "failed"; message: string };

export type Request = { call: "operations"; operations: Operation[] } | { call: "undo" | "redo" };

/** Asks for a change to the file, if it is still at `revision`. */
export async function save(revision: string, { call: name, ...content }: Request): Promise<Answer> {
  return ask(`/api/${name}`, { revision, ...content }, ({ name, source, revision }) => ({
    outcome: "saved",
    snapshot: { name, source, revision },
  }));
}

interface ExportDone {
  outcome: "exported";
  folder: string;
  written: string[];
  warnings: string[];
}

/** Asks for the files of the export, if the diagram is still at `revision`. */
export async function exportFiles(revision: string): Promise<ExportDone | NotDone> {
  return ask("/api/export", { revision }, (body) => ({ outcome: "exported", ...body }));
}

/** `read` says what the answer has when it was done. */
async function ask<Done>(path: string, content: object, read: (body: any) => Done): Promise<Done | NotDone> {
  try {
    const { status, body } = await call(path, content);
    if (status === 200) return read(body);
    if (status === 409) return { outcome: "conflict", current: body.current };
    if (status === 422) return { outcome: "refused", messages: body.messages };
    return { outcome: "failed", message: body.message };
  } catch (error) {
    return { outcome: "failed", message: (error as Error).message };
  }
}

/** Reads if there is nothing to send. */
async function call(path: string, content?: unknown) {
  const headers = { "X-Boxspec-Token": token() };
  const request = content === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(content) };
  const notRunning = () => {
    throw new Error("boxspec is not running. Start it again in the terminal and open its new address.");
  };
  const response = await fetch(path, request).catch(notRunning);
  return { status: response.status, body: await response.json().catch(notRunning) };
}
