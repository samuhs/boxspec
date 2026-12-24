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

test("while saving has stopped, no new change is accepted", async () => {
  const { session, calls, changeOutside } = await openSession();
  changeOutside();
  await session.check();
  const before = session.getState();
  expect(before.trouble).toEqual({ kind: "conflict" });
  expect(session.edit({ act: "move", id: "shop", position: { x: 300, y: 300 } })).toEqual({ ok: false, messages: [] });
  expect(session.getState()).toEqual(before);
  expect(calls).toEqual([]);
});

test("while saving has stopped, there is nothing to undo or redo", async () => {
  const { session, calls, element, settled, changeOutside } = await openSession();
  session.edit([setting(shop, "stack", "Go")]);
  session.edit([setting(shop, "stack", "Rust")]);
  expect(session.undo()).toBe(true);
  await settled();
  changeOutside();
  await session.check();
  calls.length = 0;
  expect([session.undo(), session.redo()]).toEqual([false, false]);
  expect(session.getState().pending).toEqual([]);
  await session.load();
  expect(calls).toEqual([]);
  expect(element("shop")).toMatchObject({ stack: "Go" });
});

/** What the author types in a field, without leaving it. */
const typing = (session: Session, target: Target, field: string, value: string) =>
  session.typeField({ target, title: "a system", field, shown: value, operation: setting(target, field, value) });

test("undo takes back what is still being typed in a field, and redo brings it back", async () => {
  const { session, calls, element, settled } = await openSession();
  session.edit([setting(shop, "stack", "Go")]);
  typing(session, stock, "stack", "Rust");
  session.undo();
  await settled();
  expect(calls).toEqual(["operations", "operations", "undo"]);
  expect([element("shop"), element("stock")]).toEqual([{ ...system("shop"), stack: "Go" }, system("stock")]);
  expect(session.getState().fields).toEqual([]);
  session.redo();
  await settled();
  expect(element("stock")).toMatchObject({ stack: "Rust" });
});

test("while saving has stopped, nothing new can be typed in a field or as a name", async () => {
  const { session, changeOutside } = await openSession();
  changeOutside();
  await session.check();
  const before = session.getState();
  typing(session, shop, "stack", "Go");
  session.startRename(shop, "system", "shop");
  expect(session.getState()).toEqual(before);
});

test("what was already being typed when saving stopped can be finished, and waits with what was not saved", async () => {
  const { session, element, settled, changeOutside } = await openSession();
  typing(session, shop, "stack", "Ru");
  typing(session, stock, "stack", "Zig");
  session.startRename(stock, "system", "stock");
  changeOutside();
  await session.check();

  typing(session, shop, "stack", "Rust");
  session.finishField(shop, "stack");
  session.typeName("inventory");
  session.finishRename();
  session.closeFields();
  const summaries = ["Set stack of system shop to Rust.", "Renamed system stock to inventory.", "Set stack of system inventory to Zig."];
  expect(session.getState().pending.map(({ summary }) => summary)).toEqual(summaries);
  expect(JSON.parse(session.getState().source).elements).toMatchObject([{ stack: "Rust" }, { name: "inventory", stack: "Zig" }]);
  // Once finished, going back to it is something new.
  typing(session, shop, "stack", "Go");
  expect(session.getState().fields).toEqual([]);

  await session.load();
  expect(session.getState()).toMatchObject({ trouble: undefined, pending: [], unsaved: summaries.map((summary) => ({ summary })) });
  expect(element("shop")).toEqual(system("shop"));
  expect(session.edit([setting(shop, "stack", "Go")]).ok).toBe(true);
  await settled();
  expect(element("shop")).toMatchObject({ stack: "Go" });
});

test("a refused value can still be put right, or replace another one, while saving has stopped", async () => {
  const { session, changeOutside } = await openSession();
  typing(session, shop, "name", "stock");
  session.finishField(shop, "name");
  expect(session.getState().fields[0]!.messages).not.toEqual([]);
  session.edit([setting(shop, "name", "store")]);
  await expect.poll(() => session.getState().pending).toEqual([]);
  changeOutside();
  await session.check();
  typing(session, shop, "name", "sales");
  session.finishField(shop, "name");
  expect(session.getState().fields).toMatchObject([{ isOutdated: true, messages: ["This was changed to store while you were typing."] }]);
  session.replaceField(shop, "name");
  expect(session.getState()).toMatchObject({ fields: [], pending: [{ summary: "Renamed system store to sales." }] });
});

test("what was not saved when the server was lost goes in with another try, in order and one step each", async () => {
  const { session, server, calls, diagram, element, settled } = await openSession();
  const { save, loadDiagram } = server;
  const lost = { outcome: "failed", message: "boxspec is not running." } as const;
  server.save = async () => lost;
  server.loadDiagram = async () => Promise.reject(new Error(lost.message));
  typing(session, stock, "stack", "Zig");
  session.edit([setting(shop, "stack", "Go")]);
  await settled();
  expect(session.getState().trouble).toEqual({ kind: "failed", message: lost.message });
  expect(session.edit([{ op: "remove", target: shop }]).ok).toBe(false);
  session.closeFields();
  // A reload that fails takes nothing away.
  await session.load();
  expect(session.getState().pending).toHaveLength(2);
  expect(diagram()).toEqual(START);

  Object.assign(server, { save, loadDiagram });
  await session.retry();
  expect(session.getState()).toMatchObject({ trouble: undefined, pending: [], unsaved: [] });
  expect([element("shop"), element("stock")]).toMatchObject([{ stack: "Go" }, { stack: "Zig" }]);
  session.undo();
  await settled();
  expect([element("shop"), element("stock")]).toEqual([{ ...system("shop"), stack: "Go" }, system("stock")]);
  expect(calls).toEqual(["operations", "operations", "undo"]);
});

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

test("changes made while another one is on its way wait for it, and stop with it", async () => {
  const { session, server, calls, changeOutside } = await openSession();
  const { save } = server;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  server.save = async (...request) => {
    await held;
    return save(...request);
  };
  session.edit([setting(shop, "stack", "Go")]);
  expect(session.edit([setting(shop, "stack", "Rust")]).ok).toBe(true);
  expect(session.undo()).toBe(true);
  changeOutside();
  release();
  await expect.poll(() => session.getState().trouble).toEqual({ kind: "conflict" });
  expect(calls).toEqual(["operations"]);
  expect(session.edit([setting(shop, "stack", "Zig")]).ok).toBe(false);
  await session.load();
  // An undo that did not happen has nothing to copy.
  expect(session.getState().unsaved.map(({ summary }) => summary)).toEqual([
    "Set stack of system shop to Go.",
    "Set stack of system shop to Rust.",
  ]);
});

test("undoing a removal takes back only that, and what is typed since then stays", async () => {
  const { session, calls, diagram, settled } = await openSession();
  session.edit([{ op: "remove", target: shop }]);
  await settled();
  typing(session, stock, "stack", "Go");
  session.undoRemoval();
  await settled();
  expect(calls).toEqual(["operations", "undo"]);
  expect(diagram()).toEqual(START);
  expect(session.getState().fields).toMatchObject([{ shown: "Go", messages: [] }]);
});
