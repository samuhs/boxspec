import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describeFileError } from "../file-error.js";
import { readSnapshot } from "./diagram-file.js";

/** Only the author's own computer can reach it. */
const ADDRESS = "127.0.0.1";

const DIAGRAM_CALL = "/api/diagram";

/** The browser runs and loads only what this server sends, and nothing written inside the page. */
const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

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
  let origin = "";

  const server = createServer((request, response) => {
    // Nothing decodes or joins this path: it only finds an entry among those known below.
    const path = request.url!.split("?")[0]!;
    const isCall = path.startsWith("/api/");
    if (!isFromCanvas(request, origin) || (isCall && !hasToken(request, token))) {
      return sendJson(response, 403, {
        message: "boxspec does not accept this address. Open the one that it shows in the terminal.",
      });
    }
    const file = files.get(path);
    if (path !== DIAGRAM_CALL && !file) return sendJson(response, 404, { message: "Not found." });
    if (request.method !== "GET") return sendJson(response, 405, { message: "Only GET is accepted here." });
    if (file) return send(response, 200, file.type, file.content);
    sendDiagram(response, diagramPath);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, ADDRESS, resolve);
  });

  origin = `http://${ADDRESS}:${(server.address() as AddressInfo).port}`;
  return {
    url: `${origin}/#${token}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

/**
 * A page of another site can send requests here. It cannot hide its origin, and if it uses a
 * domain that points to this computer, the browser says so in "Host".
 */
function isFromCanvas({ headers }: IncomingMessage, origin: string): boolean {
  return `http://${headers.host}` === origin && (headers.origin === undefined || headers.origin === origin);
}

function hasToken({ headers }: IncomingMessage, token: string): boolean {
  // Digests have the same size, so the time of the comparison says nothing about the token.
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(String(headers["x-boxspec-token"])), digest(token));
}

function sendDiagram(response: ServerResponse, path: string): void {
  let snapshot;
  try {
    snapshot = readSnapshot(path);
  } catch (error) {
    return sendJson(response, 500, { message: `Cannot read ${path}: ${describeFileError(error)}` });
  }
  sendJson(response, 200, snapshot);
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
  response.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type, "Cache-Control": "no-store" }).end(content);
}
