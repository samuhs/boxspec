import type { Snapshot } from "../server/diagram-file.js";

/** The server only answers to whoever has the token, which is in the address of the page. */
const token = () => location.hash.slice(1);

export async function loadDiagram(): Promise<Snapshot> {
  const response = await fetch("/api/diagram", { headers: { "X-Boxspec-Token": token() } }).catch(() => {
    throw new Error("boxspec is not running. Start it again in the terminal and open its new address.");
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message);
  return body;
}
