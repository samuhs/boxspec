import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Session, type SaveAnswer, type Server } from "../../src/canvas/session.js";
import type { Diagram, Operation, Target } from "../../src/core/index.js";
import { DiagramFile } from "../../src/server/diagram-file.js";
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
  let isAnswerLost = false;
  const server = {
    loadDiagram: async () => file.read(),
    save: async (revision, request): Promise<SaveAnswer> => {
      calls.push(request.call);
      const answer = request.call === "operations" ? file.edit(revision, request.operations) : file[request.call](revision);
      if (!isAnswerLost) return answer;
      isAnswerLost = false;
      return { outcome: "failed", message: "The answer was lost." };
    },
    exportFiles: async (revision) => file.export(revision),
  } satisfies Server;
  const session = new Session(server);
  await session.load();
  const spoil = () => {
    const text = readFileSync(path);
    writeFileSync(path, "{");
    return () => writeFileSync(path, text);
  };
  const diagram = (): Diagram => JSON.parse(readFileSync(path, "utf8"));
  return {
    session,
    server,
    /** What the page asked for, in order. */
    calls,
    diagram,
    element: (id: string) => diagram().elements.find((element) => element.id === id),
    /** Someone else changes the file. */
    changeOutside: (change: (diagram: Diagram) => void) => {
      const changed = diagram();
      change(changed);
      writeFileSync(path, JSON.stringify(changed));
    },
    /** Someone else leaves the file with an error, and the page notices it. Gives what puts the file back. */
    breakOutside: async () => {
      const putRight = spoil();
      await session.check();
      await session.check();
      return putRight;
    },
    /** The same, before the page notices it. */
    spoil,
    /** The next change is written, but the page does not hear of it. */
    loseAnswer: () => (isAnswerLost = true),
    /** Waits for everything that is on its way. */
    settled: () => expect.poll(() => session.getState().trouble !== undefined || session.getState().pending.length === 0).toBe(true),
  };
}

test("while saving has stopped, no new change is accepted", async () => {
  const { session, calls, breakOutside } = await openSession();
  await breakOutside();
  const before = session.getState();
  expect(before.trouble).toEqual({ kind: "conflict" });
  expect(session.edit({ act: "move", id: "shop", position: { x: 300, y: 300 } })).toEqual({ ok: false, messages: [] });
  expect(session.getState()).toEqual(before);
  expect(calls).toEqual([]);
});

test("while saving has stopped, there is nothing to undo or redo", async () => {
  const { session, calls, element, settled, breakOutside } = await openSession();
  session.edit([setting(shop, "stack", "Go")]);
  session.edit([setting(shop, "stack", "Rust")]);
  expect(session.undo()).toBe(true);
  await settled();
  const putRight = await breakOutside();
  calls.length = 0;
  expect([session.undo(), session.redo()]).toEqual([false, false]);
  expect(session.getState().pending).toEqual([]);
  putRight();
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
  const { session, breakOutside } = await openSession();
  await breakOutside();
  const before = session.getState();
  typing(session, shop, "stack", "Go");
  session.startRename(shop, "system", "shop");
  expect(session.getState()).toEqual(before);
});

test("what was already being typed when saving stopped can be finished, and waits with what was not saved", async () => {
  const { session, element, settled, breakOutside } = await openSession();
  typing(session, shop, "stack", "Ru");
  typing(session, stock, "stack", "Zig");
  session.startRename(stock, "system", "stock");
  const putRight = await breakOutside();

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

  putRight();
  await session.load();
  expect(session.getState()).toMatchObject({ trouble: undefined, pending: [], unsaved: summaries.map((summary) => ({ summary })) });
  expect(element("shop")).toEqual(system("shop"));
  expect(session.edit([setting(shop, "stack", "Go")]).ok).toBe(true);
  await settled();
  expect(element("shop")).toMatchObject({ stack: "Go" });
});

test("a refused value can still be put right, or replace another one, while saving has stopped", async () => {
  const { session, breakOutside } = await openSession();
  typing(session, shop, "name", "stock");
  session.finishField(shop, "name");
  expect(session.getState().fields[0]!.messages).not.toEqual([]);
  session.edit([setting(shop, "name", "store")]);
  await expect.poll(() => session.getState().pending).toEqual([]);
  await breakOutside();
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
  changeOutside(({ elements }) => void Object.assign(elements[0]!, { stack: "Java" }));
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

const shownElement = (session: Session, id: string) =>
  (JSON.parse(session.getState().source) as Diagram).elements.find((element) => element.id === id);

test("what changed outside is shown, said and marked, and what is being typed stays", async () => {
  const { session, element, settled, changeOutside } = await openSession();
  typing(session, stock, "stack", "Zi");
  session.startRename(stock, "system", "stock");
  session.typeName("inven");
  session.typeLine({ text: "billing: Go", about: "the drawing", isRefused: false });
  changeOutside(({ elements }) => {
    Object.assign(elements[0]!, { stack: "Go" });
    elements.push(system("bank") as Diagram["elements"][number]);
  });
  await session.check();
  expect(shownElement(session, "shop")).toMatchObject({ stack: "Go" });
  const state = session.getState();
  expect(state).toMatchObject({
    trouble: undefined,
    unsaved: [],
    done: { summary: "Changed outside this page: 1 new, 1 changed." },
    draft: { name: "inven" },
    fields: [{ shown: "Zi" }],
    line: { text: "billing: Go" },
  });
  expect([...state.arrived!.changed].sort()).toEqual(["bank", "shop"]);
  expect([...state.arrived!.added]).toEqual(["bank"]);

  typing(session, stock, "stack", "Zig");
  session.finishField(stock, "stack");
  session.finishRename();
  await settled();
  expect(element("stock")).toMatchObject({ name: "inven", stack: "Zig" });
  expect(element("shop")).toMatchObject({ stack: "Go" });
});

test("a change made over an older file goes in when it is about something else", async () => {
  const { session, diagram, settled, changeOutside } = await openSession();
  changeOutside(({ elements }) => void Object.assign(elements[0]!, { stack: "Go" }));
  session.edit([setting(shop, "repository", "shop")]);
  session.edit([{ op: "add", element: { type: "system", name: "bank" } }, { op: "connect", from: "shop", to: "bank" }]);
  await settled();
  expect(session.getState()).toMatchObject({ trouble: undefined, unsaved: [] });
  expect(diagram().elements).toMatchObject([{ stack: "Go", repository: "shop" }, {}, { id: "bank" }]);
  expect(diagram().relations).toMatchObject([{ from: "shop", to: "bank" }]);
});

test("a change to what also changed outside overwrites nothing", async () => {
  const changes: [string, Operation[], (diagram: Diagram) => void][] = [
    ["the same field", [setting(shop, "stack", "Rust")], ({ elements }) => void Object.assign(elements[0]!, { stack: "Go" })],
    ["a removal of what changed", [{ op: "remove", target: shop }], ({ elements }) => void Object.assign(elements[0]!, { stack: "Go" })],
    [
      "a removal of what got another place",
      [{ op: "remove", target: shop }],
      (diagram) => void Object.assign(diagram, { layout: { shop: { x: 9, y: 9 } } }),
    ],
    [
      "a removal that would take a new relation",
      [{ op: "remove", target: shop }],
      (diagram) => void Object.assign(diagram, { relations: [{ id: "r", from: "shop", to: "stock" }] }),
    ],
    ["something that is gone", [setting(shop, "stack", "Rust")], (diagram) => void diagram.elements.shift()],
    [
      "the same place",
      [{ op: "place", layout: { shop: { x: 1, y: 1 } } }],
      (diagram) => void Object.assign(diagram, { layout: { shop: { x: 9, y: 9 } } }),
    ],
    [
      "a new box whose id was taken",
      [{ op: "add", element: { type: "system", name: "Bank!" } }, setting({ kind: "element", id: "bank" }, "stack", "Rust")],
      ({ elements }) => void elements.push(system("bank") as Diagram["elements"][number]),
    ],
  ];
  for (const [about, operations, outside] of changes) {
    const { session, diagram, changeOutside } = await openSession();
    changeOutside(outside);
    const before = diagram();
    session.edit(operations);
    await expect.poll(() => session.getState().trouble, { message: about }).toEqual({ kind: "conflict" });
    expect(diagram(), about).toEqual(before);
    expect(session.getState().pending, about).toHaveLength(1);
  }
});

test("a name that changed outside while another one was being typed is not overwritten without asking", async () => {
  const { session, element, settled, changeOutside } = await openSession();
  session.startRename(shop, "system", "shop");
  session.typeName("store");
  changeOutside(({ elements }) => void Object.assign(elements[0]!, { name: "market" }));
  await session.check();
  session.finishRename();
  expect(session.getState().draft).toMatchObject({ name: "store", messages: ["This was changed to market while you were typing."] });
  expect(element("shop")).toMatchObject({ name: "market" });
  // Leaving the name is not choosing it, and neither is what comes after.
  session.finishRename();
  session.exportFiles();
  await settled();
  expect(element("shop")).toMatchObject({ name: "market" });
  session.submitRename(); // The author insists.
  await settled();
  expect(element("shop")).toMatchObject({ name: "store" });
});

test("undo and redo go through what changed outside, one step each", async () => {
  const { session, diagram, element, settled, changeOutside } = await openSession();
  session.edit([setting(shop, "stack", "Go")]);
  await settled();
  changeOutside(({ elements }) => void Object.assign(elements[1]!, { stack: "Rust" }));
  await session.check();
  session.edit([setting(shop, "repository", "shop")]);
  await settled();
  const last = diagram();
  for (const [shopNow, stockNow] of [
    [{ ...system("shop"), stack: "Go" }, { ...system("stock"), stack: "Rust" }],
    [{ ...system("shop"), stack: "Go" }, system("stock")],
    [system("shop"), system("stock")],
  ]) {
    session.undo();
    await settled();
    expect([element("shop"), element("stock")]).toEqual([shopNow, stockNow]);
  }
  for (let count = 0; count < 3; count++) session.redo();
  await settled();
  expect(diagram()).toEqual(last);
});

test("an undo asked for over an older file does not undo something else", async () => {
  const { session, element, settled, changeOutside } = await openSession();
  session.edit([setting(shop, "stack", "Go")]);
  await settled();
  changeOutside(({ elements }) => void Object.assign(elements[1]!, { stack: "Rust" }));
  session.undo();
  await settled();
  expect([element("shop"), element("stock")]).toMatchObject([{ stack: "Go" }, { stack: "Rust" }]);
  expect(session.getState()).toMatchObject({
    trouble: undefined,
    done: { summary: "The file changed outside this page before that, so nothing was undone." },
  });
  expect(shownElement(session, "stock")).toMatchObject({ stack: "Rust" });
});

test("a file with an error leaves the drawing as it was, and the page goes on when it is put right", async () => {
  const { session, settled, element, breakOutside } = await openSession();
  const { source } = session.getState();
  const putRight = await breakOutside();
  expect(session.getState()).toMatchObject({ source, trouble: { kind: "conflict" } });
  putRight();
  await session.check();
  expect(session.getState().trouble).toBeUndefined();
  session.edit([setting(shop, "stack", "Go")]);
  await settled();
  expect(element("shop")).toMatchObject({ stack: "Go" });
});

test("a change made while the file had an error is saved when it is put right", async () => {
  const { session, element, settled, changeOutside, spoil } = await openSession();
  const putRight = spoil();
  session.edit([setting(shop, "stack", "Go")]);
  await expect.poll(() => session.getState().trouble).toEqual({ kind: "conflict" });
  putRight();
  changeOutside(({ elements }) => void Object.assign(elements[1]!, { stack: "Rust" }));
  await session.follow();
  await settled();
  expect(session.getState()).toMatchObject({ trouble: undefined, unsaved: [] });
  expect([element("shop"), element("stock")]).toMatchObject([{ stack: "Go" }, { stack: "Rust" }]);
});

test("a file that had an error for a moment leaves the history as it was", async () => {
  const { session, element, settled, breakOutside } = await openSession();
  for (const stack of ["Go", "Rust"]) session.edit([setting(shop, "stack", stack)]);
  await settled();
  session.undo();
  await settled();
  const putRight = await breakOutside();
  putRight();
  await session.check();
  session.redo();
  await settled();
  expect(element("shop")).toMatchObject({ stack: "Rust" });
  session.undo();
  await settled();
  expect(element("shop")).toMatchObject({ stack: "Go" });
});

test("an undo whose answer was lost is not done twice, and is said to be done", async () => {
  const { session, element, settled, loseAnswer } = await openSession();
  for (const stack of ["Go", "Rust"]) session.edit([setting(shop, "stack", stack)]);
  await settled();
  loseAnswer();
  session.undo();
  await expect.poll(() => session.getState().trouble).toMatchObject({ kind: "failed" });
  await session.retry();
  await settled();
  expect(element("shop")).toMatchObject({ stack: "Go" });
  expect(session.getState()).toMatchObject({ trouble: undefined, done: { summary: "Undid the last change." } });
});

test("what arrives in a collapsed system marks the system", async () => {
  const { session, changeOutside } = await openSession();
  changeOutside((diagram) => void Object.assign(diagram, { layout: { shop: { x: 0, y: 0, collapsed: true } } }));
  await session.check();
  changeOutside(({ elements }) => void Object.assign(elements[0]!, { items: [{ id: "part", type: "component", name: "Part" }] }));
  await session.check();
  expect(session.getState().arrived!.changed).toContain("shop");
});
