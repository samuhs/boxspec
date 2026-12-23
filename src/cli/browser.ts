import { spawn } from "node:child_process";

/** The program that opens an address in the default browser. The address is always its last argument. */
function opener(): [command: string, ...args: string[]] {
  if (process.platform === "darwin") return ["open"];
  if (process.platform === "win32") return ["rundll32", "url.dll,FileProtocolHandler"];
  return ["xdg-open"];
}

/**
 * Opens an address in the default browser, without a shell that could interpret it.
 * `onFailure` runs if the system says that it did not open.
 */
export function openInBrowser(url: string, onFailure: () => void): void {
  const [command, ...args] = opener();
  // Detached, so that Ctrl+C does not close a browser that started here.
  const child = spawn(command, [...args, url], { detached: true, stdio: "ignore" });
  child.once("error", onFailure);
  child.once("exit", (code) => {
    if (code) onFailure();
  });
  child.unref();
}
