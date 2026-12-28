import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { diagramTools } from "../mcp/server.js";

/** Serves the diagrams of this folder to an agent until it goes away. Only its messages may go to stdout. */
export function serveMcp(): void {
  const { createServer, close } = diagramTools(process.cwd());
  serveStdio(createServer, { onerror: (error) => console.error(error.message) });
  // The screens that the agent opened would keep the process alive.
  process.stdin.once("end", () => void close());
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void close().finally(() => process.exit(0)));
  }
}
