import type { Operation } from "../core/index.js";
import type { Snapshot } from "../server/diagram-file.js";

/** The server only answers to whoever has the token, which is in the address of the page. */
const token = () => location.hash.slice(1);

export async function loadDiagram(): Promise<Snapshot> {
  const { status, body } = await call("/api/diagram");
  if (status !== 200) throw new Error(body.message);
  return body;
}

export type Answer =
  | { outcome: "saved"; snapshot: Snapshot }
  /** The file changed outside this page, and nothing was written. */
  | { outcome: "conflict"; current: Snapshot }
  /** The diagram does not accept the change. */
  | { outcome: "refused"; messages: string[] }
  /** The change may be fine, but it could not be written. */
  | { outcome: "failed"; message: string };

export type Request = { call: "operations"; operations: Operation[] } | { call: "undo" | "redo" };

/** Asks for a change to the file, if it is still at `revision`. */
export async function save(revision: string, { call: name, ...content }: Request): Promise<Answer> {
  try {
    const { status, body } = await call(`/api/${name}`, { revision, ...content });
    if (status === 200) {
      return { outcome: "saved", snapshot: { name: body.name, source: body.source, revision: body.revision } };
    }
    if (status === 409) return { outcome: "conflict", current: body.current };
    if (status === 422) return { outcome: "refused", messages: body.messages };
    return { outcome: "failed", message: body.message };
  } catch (error) {
    return { outcome: "failed", message: (error as Error).message };
  }
}

export type ExportAnswer =
  | { outcome: "exported"; folder: string; written: string[]; warnings: string[] }
  | Exclude<Answer, { outcome: "saved" }>;

/** Asks for the files of the export, if the diagram is still at `revision`. */
export async function exportFiles(revision: string): Promise<ExportAnswer> {
  try {
    const { status, body } = await call("/api/export", { revision });
    if (status === 200) return { outcome: "exported", ...body };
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
