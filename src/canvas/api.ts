import type { Snapshot } from "../server/diagram-file.js";
import type { ExportDone, NotDone, SaveAnswer, SaveRequest } from "./session.js";

/** The server only answers to whoever has the token, which is in the address of the page. */
const token = () => location.hash.slice(1);

export async function loadDiagram(): Promise<Snapshot> {
  const { status, body } = await call("/api/diagram");
  if (status !== 200) throw new Error(body.message);
  return body;
}

/** Asks for a change to the file, if it is still at `revision`. */
export async function save(revision: string, { call: name, ...content }: SaveRequest): Promise<SaveAnswer> {
  return ask(`/api/${name}`, { revision, ...content }, ({ name, source, revision }) => ({
    outcome: "saved",
    snapshot: { name, source, revision },
  }));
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
    throw new Error("Open BoxSpec is not running. Start it again in the terminal and open its new address.");
  };
  const response = await fetch(path, request).catch(notRunning);
  return { status: response.status, body: await response.json().catch(notRunning) };
}
