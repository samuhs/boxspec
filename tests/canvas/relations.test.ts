import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { openCanvas } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** Where a line is typed. Its name says what the line is about. */
const line = (page: Page, about: string | RegExp = /^Quick text/) => page.getByRole("textbox", { name: about });
const textIn = (folder: string) => readFileSync(join(folder, "test.boxspec.json"), "utf8");
const relationsIn = (folder: string) => JSON.parse(textIn(folder)).relations;
/** What the page says that Enter will do, or why it cannot. */
const preview = (page: Page, text: string | RegExp) => page.locator("#quick-text-preview").getByText(text).waitFor();
const typed = (page: Page) => line(page).inputValue();
const suggestions = (page: Page) => page.getByRole("group", { name: "Suggestions" }).getByRole("button");

const orders = {
  id: "orders",
  type: "system",
  name: "orders-api",
  items: [
    { id: "create", type: "endpoint", name: "POST /orders" },
    { id: "service", type: "component", name: "OrderService" },
  ],
};
const stock = {
  id: "stock",
  type: "system",
  name: "stock-api",
  items: [
    { id: "get-stock", type: "endpoint", name: "GET /stock/{sku}" },
    { id: "counter", type: "component", name: "StockCounter" },
  ],
};
const events = { id: "events", type: "queue", name: "events" };
const project = { formatVersion: 1, name: "Test", elements: [orders, stock, events] };
const BOXES = {
  orders: "System orders-api, build",
  create: "Endpoint POST /orders of orders-api, build",
  service: "Component OrderService of orders-api, build",
  stock: "System stock-api, build",
  "get-stock": "Endpoint GET /stock/{sku} of stock-api, build",
  counter: "Component StockCounter of stock-api, build",
  events: "Shared queue events, build",
};
type Id = keyof typeof BOXES;

async function openProject(diagram: object = project) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page, stop } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page, stop };
}

/** Selects a box and goes to the line, which is then about it. */
async function startLine(page: Page, id: Id) {
  await box(page, BOXES[id]).focus();
  await page.keyboard.press("Enter");
}

async function enter(page: Page, ...texts: string[]) {
  for (const text of texts) {
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  }
}

test("an arrow typed in an item links it and selects the relation", async () => {
  const { folder, page } = await openProject();
  await startLine(page, "service");
  await page.keyboard.type("-> stock-api GET /stock/{sku}");
  await preview(page, /^Add relation orders-api OrderService -> stock-api GET \/stock\/\{sku\}$/);
  await page.keyboard.press("Enter");
  await line(page, "Quick text for relation orders-api OrderService -> stock-api GET /stock/{sku}").waitFor();
  await expect.poll(() => relationsIn(folder)).toEqual([{ id: "service-get-stock", from: "service", to: "get-stock" }]);
  expect(await typed(page)).toBe("");
});

test("destinations are suggested while typing, and one is accepted with the keyboard", async () => {
  const { folder, page } = await openProject();
  await startLine(page, "service");
  await page.keyboard.type("->");
  // Everything but the box itself.
  await expect.poll(() => suggestions(page).allInnerTexts()).toEqual([
    "-> orders-api",
    "-> orders-api POST /orders",
    "-> stock-api",
    "-> stock-api GET /stock/{sku}",
    "-> stock-api StockCounter",
    "-> events",
  ]);
  // By any part of the name, with what starts like it first.
  await page.keyboard.type(" sto");
  await expect.poll(() => suggestions(page).allInnerTexts()).toEqual([
    "-> stock-api",
    "-> stock-api GET /stock/{sku}",
    "-> stock-api StockCounter",
  ]);
  await line(page).fill("-> get");
  await expect.poll(() => suggestions(page).allInnerTexts()).toEqual(["-> stock-api GET /stock/{sku}"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  expect(await typed(page)).toBe("-> stock-api GET /stock/{sku}");
  await page.keyboard.press("Enter");
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from: "service", to: "get-stock" }]);
});

test.each<[about: Id, text: string, reason: string, options: string[]]>([
  ["service", "-> billing", "No box is named billing. There is: orders-api, orders-api POST /orders, stock-api, stock-api GET /stock/{sku}, stock-api StockCounter, events.", [
    "-> orders-api",
    "-> orders-api POST /orders",
    "-> stock-api",
    "-> stock-api GET /stock/{sku}",
    "-> stock-api StockCounter",
    "-> events",
  ]],
  ["service", "-> counter", "No box is named counter. There is: stock-api StockCounter.", ["-> stock-api StockCounter"]],
  ["service", "->", 'Write where the relation goes after "->", such as "-> orders-api".', [
    "-> orders-api",
    "-> orders-api POST /orders",
    "-> stock-api",
    "-> stock-api GET /stock/{sku}",
    "-> stock-api StockCounter",
    "-> events",
  ]],
  ["service", "-> orders-api OrderService", "A relation links two boxes, and this one would go from orders-api OrderService to itself.", []],
])("a destination that does not exist shows the reason and the options: in %s, %s", async (about, text, reason, options) => {
  const { folder, page } = await openProject();
  await startLine(page, about);
  await enter(page, text);
  await page.getByRole("alert").getByText(reason, { exact: true }).waitFor();
  expect(await suggestions(page).allInnerTexts()).toEqual(options);
  expect(await typed(page)).toBe(text);
  expect(textIn(folder)).toBe(JSON.stringify(project, null, 2));
});

test("an arrow typed in the drawing or in a relation says where it can be typed", async () => {
  const { page } = await openProject({ ...project, relations: [{ id: "r", from: "service", to: "events" }] });
  await line(page).focus();
  await page.keyboard.type("-> events");
  await preview(page, '"->" is for a box, and this line is about the drawing. Select where the relation starts first.');
  await box(page, "Relation from orders-api OrderService to events").focus();
  await preview(page, '"->" is for a box, and orders-api OrderService -> events is a relation. Select where the relation starts first.');
});

test("between destinations with the same name, the author chooses", async () => {
  const twins = [
    { ...stock, items: [...stock.items, { id: "counter-2", type: "component", name: "StockCounter" }] },
    // The start of the name of another, and the same letters in another case.
    { id: "stock-only", type: "system", name: "stock" },
    { id: "loud", type: "database", name: "EVENTS" },
    // Reads like the item of a system.
    { id: "db", type: "database", name: "stock-api GET /stock/{sku}" },
  ];
  const { folder, page } = await openProject({ ...project, elements: [orders, ...twins, events] });
  const before = textIn(folder);
  await startLine(page, "service");
  await enter(page, "-> stock-api StockCounter");
  const options = ["stock-api StockCounter (id counter)", "stock-api StockCounter (id counter-2)"];
  await page.getByRole("alert").getByText(`2 boxes are named stock-api StockCounter. Choose one: ${options.join(", ")}.`).waitFor();
  expect(await suggestions(page).allInnerTexts()).toEqual(options.map((name) => `-> ${name}`));
  await line(page).fill("-> stock-api GET /stock/{sku}");
  await preview(page, "2 boxes are named stock-api GET /stock/{sku}. Choose one: stock-api GET /stock/{sku} (id get-stock), stock-api GET /stock/{sku} (id db).");
  await line(page).fill("-> Events");
  await preview(page, "2 boxes are named Events. Choose one: EVENTS, events.");
  expect(textIn(folder)).toBe(before);

  // Written in full, there is no doubt.
  await line(page).fill("-> events");
  await preview(page, "Add relation orders-api OrderService -> events");
  await line(page).fill("-> stock");
  await preview(page, /-> stock$/);
  await line(page).fill("-> stock-api StockCounter");
  await suggestions(page).nth(1).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from: "service", to: "counter-2" }]);
});

test("a destination can have any name", async () => {
  const names = ["a: b {c}", "case", "x -> y", "?", "n/a", "caf\u00e9  bar"];
  const others = names.map((name, index) => ({ id: `n${index}`, type: "database", name }));
  const { folder, page } = await openProject({ ...project, elements: [orders, ...others] });
  await box(page, BOXES.service).focus();
  for (const [index, name] of names.entries()) {
    await line(page, "Quick text for component OrderService").focus();
    // Accents may come in two pieces, and the page shows only one of two spaces.
    await page.keyboard.insertText(`-> ${name.normalize("NFD").replace(/\s+/g, " ")}`);
    await page.keyboard.press("Enter");
    await expect.poll(() => relationsIn(folder)?.at(-1)).toMatchObject({ from: "service", to: `n${index}` });
    await page.keyboard.press("Escape");
  }
});

test("Escape goes from a relation to where it starts, so that several can be typed in a row", async () => {
  const { folder, page } = await openProject();
  await startLine(page, "service");
  await enter(page, "-> stock-api GET /stock/{sku}");
  await page.getByText("Esc goes to orders-api OrderService", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await line(page, "Quick text for component OrderService of orders-api").waitFor();
  await enter(page, "-> events");
  await line(page, "Quick text for relation orders-api OrderService -> events").waitFor();
  // From a system too, and from a shared resource.
  for (let count = 0; count < 2; count++) await page.keyboard.press("Escape");
  await line(page, "Quick text for system orders-api").waitFor();
  await enter(page, "-> stock-api");
  await startLine(page, "events");
  await enter(page, "-> stock-api StockCounter");
  await line(page, "Quick text for relation events -> stock-api StockCounter").waitFor();
  await page.keyboard.press("Escape");
  await line(page, "Quick text for queue events").waitFor();
  await expect.poll(() => relationsIn(folder)).toMatchObject([
    { from: "service", to: "get-stock" },
    { from: "service", to: "events" },
    { from: "orders", to: "stock" },
    { from: "events", to: "counter" },
  ]);
});

test("a second relation between the same boxes says that there is one already", async () => {
  const { folder, page } = await openProject({ ...project, relations: [{ id: "r", from: "service", to: "events" }] });
  await startLine(page, "service");
  await page.keyboard.type("-> events");
  await preview(page, "Add another relation orders-api OrderService -> events");
  await page.keyboard.press("Enter");
  await expect.poll(() => relationsIn(folder)).toHaveLength(2);
  expect(new Set(relationsIn(folder).map(({ id }: { id: string }) => id)).size).toBe(2);
});

/** One between systems, and one that stays inside orders-api. */
const linked = {
  ...project,
  relations: [
    { id: "asks", from: "service", to: "get-stock", scenarios: ["sku com estoque: pedido criado"] },
    { id: "uses", from: "create", to: "service" },
  ],
};
const ARROWS = {
  asks: "Relation from orders-api OrderService to stock-api GET /stock/{sku}",
  uses: "Relation from orders-api POST /orders to orders-api OrderService",
};

test.each<[text: string, summary: string, field: string, value: unknown]>([
  ["protocol: gRPC", "Set protocol of # to gRPC", "protocol", "gRPC"],
  ["protocol: n/a", "Set protocol of # to not applicable", "protocol", { notApplicable: true }],
  ["sync", "Set mode of # to sync", "sync", true],
  ["async", "Set mode of # to async", "sync", false],
  ["timeout: 1 s", "Set timeout of # to 1 s", "timeout", "1 s"],
  ["fail: recusa com 503", "Set failure behavior of # to recusa com 503", "onFailure", "recusa com 503"],
  ["fail: n/a", "Set failure behavior of # to not applicable", "onFailure", { notApplicable: true }],
  ["case: sku sem estoque: pedido recusado", "Add case to #: sku sem estoque: pedido recusado", "scenarios", [
    "sku com estoque: pedido criado",
    "sku sem estoque: pedido recusado",
  ]],
  ["note: um sku por vez", "Add note to #: um sku por vez", "notes", ["um sku por vez"]],
  ["? e se demorar?", "Add question about #: e se demorar?", "questions", ["e se demorar?"]],
])("a relation takes its data by text: %s", async (text, summary, field, value) => {
  const { folder, page } = await openProject(linked);
  await box(page, ARROWS.asks).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await preview(page, summary.replace("#", "orders-api OrderService -> stock-api GET /stock/{sku}"));
  await page.keyboard.press("Enter");
  await expect.poll(() => relationsIn(folder)[0][field]).toEqual(value);
  // It stays selected for the next line.
  await line(page, "Quick text for relation orders-api OrderService -> stock-api GET /stock/{sku}").waitFor();
});

test("what a relation already has is shown before it is replaced", async () => {
  const { page } = await openProject({
    ...linked,
    relations: [{ ...linked.relations[0], sync: true, onFailure: "recusa" }],
  });
  const about = "orders-api OrderService -> stock-api GET /stock/{sku}";
  await box(page, ARROWS.asks).focus();
  await line(page).fill("async");
  await preview(page, `Change mode of ${about} from sync to async`);
  await line(page).fill("fail: n/a");
  await preview(page, `Change failure behavior of ${about} from recusa to not applicable`);
});

const INSIDE = "A case is for a relation between systems or with a shared resource, and this one stays inside one system.";

test("a case in a relation inside one system is refused with the reason", async () => {
  const { folder, page } = await openProject(linked);
  const before = textIn(folder);
  await box(page, ARROWS.uses).focus();
  await page.keyboard.press("Enter");
  // It is not offered either.
  expect(await suggestions(page).allInnerTexts()).toEqual(["protocol:", "sync", "async", "timeout:", "fail:", "note:", "?"]);
  await enter(page, "case: sku sem estoque: pedido recusado");
  await page.getByRole("alert").getByText(INSIDE).waitFor();
  expect(await typed(page)).toBe("case: sku sem estoque: pedido recusado");
  expect(textIn(folder)).toBe(before);
});

const ABOUT_ASKS = "orders-api OrderService -> stock-api GET /stock/{sku} is a relation.";

test.each<[about: Id | keyof typeof ARROWS | undefined, text: string, reason: string]>([
  ["asks", "timeout: n/a", '"timeout" cannot be "n/a". Write its value, or leave it out.'],
  ["asks", "case: n/a", '"case" cannot be "n/a". Write its value, or leave it out.'],
  ["asks", "async: sim", 'Write only "async".'],
  ["asks", "protocol:", 'Write a value after "protocol:".'],
  ["asks", "status: change", `and ${ABOUT_ASKS}`],
  ["asks", "stack: Go", `"stack" is for a system, and ${ABOUT_ASKS}`],
  ["asks", "retry twice", "A relation takes only lines that start with protocol:, sync, async, timeout:, fail:, case:, note: or ?."],
  ["service", "timeout: 1 s", '"timeout" is for a relation, and OrderService is a component.'],
  ["orders", "async", '"async" is for a relation, and orders-api is a system.'],
  ["orders", "case: a: b", '"case" is for a relation, and orders-api is a system.'],
  [undefined, "protocol: gRPC", '"protocol" is for a relation, and this line is about the drawing.'],
])("a line about relations in the wrong place stays with the reason: in %s, %s", async (about, text, reason) => {
  const { folder, page } = await openProject(linked);
  const before = textIn(folder);
  if (about) await box(page, { ...BOXES, ...ARROWS }[about]).focus();
  await line(page).focus();
  await enter(page, text);
  await page.getByRole("alert").getByText(reason).waitFor();
  expect(await typed(page)).toBe(text);
  expect(textIn(folder)).toBe(before);
});
