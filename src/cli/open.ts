import { startServer } from "../server/server.js";

/** Shows a diagram in the browser. Returns once it is being served; the process goes on until `Ctrl+C`. */
export async function open(path: string): Promise<void> {
  const server = await startServer(path);
  console.log(`${path} is open at ${server.url}`);
}
