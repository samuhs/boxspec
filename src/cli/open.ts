import { writeFileSync } from "node:fs";
import { basename } from "node:path";
import { emptyDiagram } from "../core/index.js";
import { describeFileError, errorCode } from "../file-error.js";
import { readSnapshot } from "../server/diagram-file.js";
import { startServer } from "../server/server.js";
import { openInBrowser } from "./browser.js";
import { CliError } from "./cli-error.js";

/** Shows a diagram in the browser. Returns once it is being served; the process goes on until `Ctrl+C`. */
export async function open(path: string): Promise<void> {
  createIfMissing(path);
  try {
    readSnapshot(path);
  } catch (error) {
    throw new CliError(`Cannot read ${path}: ${describeFileError(error)}`);
  }
  const server = await startServer(path);
  console.log(`${path} is open at ${server.url}\nPress Ctrl+C to stop.`);
  if (process.env.BROWSER !== "none") {
    openInBrowser(server.url, () => console.error("The browser did not open. Open the address above in it."));
  }

  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void server.close());
}

function createIfMissing(path: string): void {
  const name = basename(path).replace(/(\.boxspec)?\.json$/i, "").replace(/\s+/g, " ").trim();
  try {
    writeFileSync(path, emptyDiagram(name || "Untitled"), { flag: "wx" }); // Never over a file that exists.
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT") {
      throw new CliError(`Cannot create ${path}: the folder does not exist. Create it, or check the path.`);
    }
    if (code !== "EEXIST" && code !== "EISDIR") throw new CliError(`Cannot create ${path}: ${describeFileError(error)}`);
    return;
  }
  console.log(`Created ${path}`);
}
