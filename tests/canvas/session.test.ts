import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Session, type SaveAnswer, type Server } from "../../src/canvas/session.js";
import type { Diagram, Operation, Target } from "../../src/core/index.js";
import { DiagramFile, readSnapshot } from "../../src/server/diagram-file.js";
import { tempFolder, writeDiagram } from "../cli.js";

// What a session accepts and when, at its interface. What the author sees of it is tested in a browser, in the other
// files of this folder.

const shop: Target = { kind: "element", id: "shop" };
const stock: Target = { kind: "element", id: "stock" };
const system = (id: string) => ({ id, type: "system", name: id });
const START = { formatVersion: 1, name: "Test", elements: [system("shop"), system("stock")] };
const setting = (target: Target, field: string, value: string): Operation => ({ op: "set", target, field, value });

/** A session over a real file, without the network between them. */
async function openSession() {
  const folder = tempFolder();
  writeDiagram(folder, START);
  const path = join(folder, "test.boxspec.json");
  const file = new DiagramFile(path);
  const calls: string[] = [];
  const server = {
    loadDiagram: async () => readSnapshot(path),
    save: async (revision, request): Promise<SaveAnswer> => {
      calls.push(request.call);
      return request.call === "operations" ? file.edit(revision, request.operations) : file[request.call](revision);
    },
    exportFiles: async (revision) => file.export(revision),
  } satisfies Server;
  const session = new Session(server);
  await session.load();
  const diagram = (): Diagram => JSON.parse(readFileSync(path, "utf8"));
  return {
    session,
    server,
    /** What the page asked for, in order. */
    calls,
    diagram,
    element: (id: string) => diagram().elements.find((element) => element.id === id),
    /** Someone else changes the file. */
    changeOutside: () => writeFileSync(path, JSON.stringify({ ...diagram(), objective: "Vender" })),
    /** Waits for everything that is on its way. */
    settled: () => expect.poll(() => session.getState().trouble !== undefined || session.getState().pending.length === 0).toBe(true),
  };
}

test("a change that was written, but whose answer was lost, is not a conflict", async () => {
  const { session, server, element } = await openSession();
  const { save } = server;
  server.save = async (...request) => {
    await save(...request);
    return { outcome: "failed", message: "boxspec is not running." };
  };
  session.edit([setting(shop, "stack", "Go")]);
  await expect.poll(() => session.getState().trouble?.kind).toBe("failed");
  server.save = save;
  await session.retry();
  expect(session.getState()).toMatchObject({ trouble: undefined, pending: [], done: { summary: "Set stack of system shop to Go." } });
  expect(element("shop")).toMatchObject({ stack: "Go" });
});
