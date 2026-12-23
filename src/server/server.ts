import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readSnapshot } from "./diagram-file.js";

/** Only the author's own computer can reach it. */
const ADDRESS = "127.0.0.1";

/** The canvas, as the build leaves it. */
const CANVAS_FOLDER = fileURLToPath(new URL("../canvas/", import.meta.url));

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

export interface CanvasServer {
  /** Where the canvas is. It has the token of the session, so only the author can see it. */
  url: string;
  close(): Promise<void>;
}

/** Serves the canvas and one diagram, on a free port. */
export async function startServer(diagramPath: string): Promise<CanvasServer> {
  const token = randomBytes(32).toString("base64url");
  const files = canvasFiles();

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname === "/api/diagram") return sendJson(response, 200, readSnapshot(diagramPath));
    const file = files.get(pathname);
    if (!file) return sendJson(response, 404, { message: "Not found." });
    send(response, 200, file.type, file.content);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, ADDRESS, resolve);
  });

  const origin = `http://${ADDRESS}:${(server.address() as AddressInfo).port}`;
  return {
    url: `${origin}/#${token}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

/** Every file of the canvas, by its address. Reading them now means that no path ever comes from the browser. */
function canvasFiles(): Map<string, { type: string; content: Buffer }> {
  const files = new Map(
    readdirSync(CANVAS_FOLDER, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        const address = `/${path.slice(CANVAS_FOLDER.length).split(sep).join("/")}`;
        const type = CONTENT_TYPES[extname(path)] ?? "application/octet-stream";
        return [address, { type, content: readFileSync(path) }];
      }),
  );
  files.set("/", files.get("/index.html")!);
  return files;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  send(response, status, "application/json; charset=utf-8", JSON.stringify(body));
}

function send(response: ServerResponse, status: number, type: string, content: string | Buffer): void {
  response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" }).end(content);
}
