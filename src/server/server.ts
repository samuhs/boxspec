import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CliError } from "../cli/cli-error.js";
import { InterruptedExport } from "../cli/export-files.js";
import { parseDiagramForCanvas, readOperations } from "../core/index.js";
import { describeFileError, describeRefusedWrite, errorCode } from "../file-error.js";
import { describeFolderError, isDiagramName, isFile, listFolder } from "./browse.js";
import { DiagramFile, readSnapshot, type SaveResult } from "./diagram-file.js";
import { remember } from "./recent.js";

/** Only the author's own computer can reach it. */
const ADDRESS = "127.0.0.1";

/** What the canvas can ask for, and how. */
const CALLS: Record<string, "GET" | "POST"> = {
  "/api/diagram": "GET",
  "/api/operations": "POST",
  "/api/undo": "POST",
  "/api/redo": "POST",
  "/api/export": "POST",
  "/api/browse": "POST",
  "/api/open": "POST",
};

/** The browser runs and loads only what this server sends, and nothing written inside the page. */
const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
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
  ".woff2": "font/woff2",
};

export interface CanvasServer {
  /** Where the canvas is. It has the token of the session, so only the author can see it. */
  url: string;
  close(): Promise<void>;
}

/** A diagram that some page may be showing. */
interface OpenDiagram {
  /** Says which diagram a call is about, so a page left open never changes the one opened after it. */
  token: string;
  /** As the author gave it. */
  path: string;
  file: DiagramFile;
}

/** Serves the canvas and one diagram, on a free port. The author can open others from the canvas. */
export async function startServer(diagramPath: string): Promise<CanvasServer> {
  const files = canvasFiles();
  /** By the real path, so that a diagram opened again goes on with the same history. */
  const diagrams = new Map<string, OpenDiagram>();
  const open = (path: string): OpenDiagram => {
    const realPath = realpathSync(path);
    const diagram = diagrams.get(realPath) ?? {
      token: randomBytes(32).toString("base64url"),
      path,
      file: new DiagramFile(path),
    };
    diagrams.set(realPath, diagram);
    remember(resolve(path));
    return diagram;
  };
  const { token } = open(diagramPath);
  let origin = "";

  const server = createServer((request, response) => {
    // Nothing decodes or joins this path: it only finds an entry among those known below.
    const path = request.url!.split("?")[0]!;
    const isCall = path.startsWith("/api/");
    const diagram = isCall ? diagramOf(request, [...diagrams.values()]) : undefined;
    if (!isFromCanvas(request, origin) || (isCall && !diagram)) {
      return sendJson(response, 403, {
        message: "Open BoxSpec does not accept this address. Open the one that it shows in the terminal.",
      });
    }
    const file = files.get(path);
    const method = file ? "GET" : Object.hasOwn(CALLS, path) && CALLS[path];
    if (!method || (!file && !diagram)) return sendJson(response, 404, { message: "Not found." });
    if (request.method !== method) return sendJson(response, 405, { message: `Only ${method} is accepted here.` });
    if (file) return send(response, 200, file.type, file.content);
    const { path: diagramPath, file: diagramFile } = diagram!;
    if (method === "GET") return sendDiagram(response, diagramFile, diagramPath);
    readBody(request).then(
      (body) => {
        if (body === TOO_BIG) {
          return sendJson(response, 413, { message: "This change is too big for the canvas. Make it in the file." });
        }
        if (path === "/api/export") return exportFiles(response, diagramFile, diagramPath, body);
        if (path === "/api/browse") return sendListing(response, diagramPath, body);
        if (path === "/api/open") return openOther(response, open, body);
        saveChange(response, diagramFile, diagramPath, path, body);
      },
      () => response.destroy(), // The page is gone.
    );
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

/** The diagram whose token the call has. */
function diagramOf({ headers }: IncomingMessage, diagrams: OpenDiagram[]): OpenDiagram | undefined {
  // Digests have the same size, so the time of the comparison says nothing about the token.
  const digest = (text: string) => createHash("sha256").update(text).digest();
  const given = digest(String(headers["x-boxspec-token"]));
  return diagrams.filter(({ token }) => timingSafeEqual(given, digest(token)))[0];
}

function sendDiagram(response: ServerResponse, diagram: DiagramFile, path: string): void {
  let snapshot;
  try {
    snapshot = diagram.read();
  } catch (error) {
    return sendJson(response, 500, { message: `Cannot read ${path}: ${describeFileError(error)}` });
  }
  sendJson(response, 200, snapshot);
}

const TOO_BIG = Symbol("too big");

/** Far more than the longest field that someone would type. */
const MAX_BODY = 1024 * 1024;

/** Undefined if it is not JSON. Of one that is too big, nothing is kept. */
async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    // It is read to the end, because a browser only looks at the answer after it sends everything.
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) return TOO_BIG;
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    return undefined;
  }
}

function saveChange(response: ServerResponse, diagram: DiagramFile, path: string, call: string, body: unknown): void {
  const change = readChange(diagram, call, body);
  if (!change) return sendJson(response, 400, { message: "This is not a change that Open BoxSpec knows." });
  let result: SaveResult;
  try {
    result = change();
  } catch (error) {
    return sendJson(response, 500, { message: `Cannot save ${path}: ${describeFileError(error)}` });
  }
  switch (result.outcome) {
    case "saved":
      return sendJson(response, 200, {
        ...result.snapshot,
        created: result.created,
        selected: result.selected,
        summary: result.summary,
      });
    case "conflict":
      return sendJson(response, 409, { current: result.current });
    case "refused":
      return sendJson(response, 422, { messages: result.messages });
  }
}

/** The folder asked for or, without one, that of the diagram. */
function sendListing(response: ServerResponse, diagramPath: string, body: unknown): void {
  const { folder = dirname(resolve(diagramPath)) } = (body ?? {}) as Record<string, unknown>;
  if (!isFullPath(folder)) return sendJson(response, 400, { message: "Say which folder to look at." });
  try {
    sendJson(response, 200, listFolder(resolve(folder), resolve(diagramPath)));
  } catch (error) {
    sendJson(response, 422, { messages: [`Cannot look at ${folder}: ${describeFolderError(error)}`] });
  }
}

/** Gives the token of another diagram. One that has errors is not opened, and nothing is ever written. */
function openOther(response: ServerResponse, open: (path: string) => OpenDiagram, body: unknown): void {
  const { path } = (body ?? {}) as Record<string, unknown>;
  if (!isFullPath(path) || !isDiagramName(path)) return sendJson(response, 400, { message: "Say which diagram to open." });
  const refuse = (message: string) => sendJson(response, 422, { messages: [message] });
  try {
    // A pipe or a device would never end.
    if (!isFile(path)) return refuse(`Cannot open ${path}: it is not there any more.`);
    const parsed = parseDiagramForCanvas(readSnapshot(path).source);
    if (!parsed.ok) {
      const [first, ...others] = parsed.problems;
      const more = others.length === 0 ? "" : ` There ${others.length === 1 ? "is 1 more error" : `are ${others.length} more errors`}.`;
      return refuse(`${basename(path)} was not opened, because it has errors. Line ${first!.line}: ${first!.message}${more}`);
    }
    sendJson(response, 200, { token: open(path).token });
  } catch (error) {
    refuse(`Cannot open ${path}: ${describeFileError(error)}`);
  }
}

function isFullPath(path: unknown): path is string {
  return typeof path === "string" && isAbsolute(path) && !path.includes("\0");
}

function exportFiles(response: ServerResponse, diagram: DiagramFile, path: string, body: unknown): void {
  const { revision } = (body ?? {}) as Record<string, unknown>;
  if (typeof revision !== "string") return sendJson(response, 400, { message: "Say which revision to export." });
  try {
    const { outcome, ...result } = diagram.export(revision);
    sendJson(response, { exported: 200, conflict: 409, refused: 422 }[outcome], result);
  } catch (error) {
    if (error instanceof InterruptedExport) return sendJson(response, 500, { message: describeInterrupted(error) });
    if (error instanceof CliError) return sendJson(response, 422, { messages: [error.message] });
    sendJson(response, 500, { message: `Cannot read ${path}: ${describeFileError(error)}` });
  }
}

/** Says more than the command, whose author can look at the folder in the same terminal. */
function describeInterrupted({ step, cause, written }: InterruptedExport): string {
  const code = errorCode(cause);
  const move = "Move it or give it another name, and export again.";
  const notAllowed = "the disk does not allow it. Check the permissions of the export folder.";
  let reason = describeRefusedWrite(cause, notAllowed) ?? describeFileError(cause);
  if (code === "EEXIST" || code === "ENOTDIR") reason = `there is a file where a folder is needed. ${move}`;
  if (code === "EISDIR") reason = `there is a folder with the name of this file. ${move}`;
  const count = written.length === 1 ? "1 file was" : `${written.length} files were`;
  return `${step}: ${reason}${written.length > 0 ? `\n\n${count} written before that.` : ""}`;
}

function readChange(diagram: DiagramFile, call: string, body: unknown): (() => SaveResult) | undefined {
  const { revision, operations: wanted } = (body ?? {}) as Record<string, unknown>;
  if (typeof revision !== "string") return undefined;
  if (call === "/api/undo") return () => diagram.undo(revision);
  if (call === "/api/redo") return () => diagram.redo(revision);
  const operations = readOperations(wanted);
  return operations && (() => diagram.edit(revision, operations));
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
