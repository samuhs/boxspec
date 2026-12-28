import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { pictureOf } from "../../src/canvas/picture.js";
import { boxspec, filesIn, tempFolder, writeDiagram } from "../cli.js";
import { breakFile, openCanvas } from "./canvas.js";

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

test("the name of the box itself is never taken for another one", async () => {
  const items = [...stock.items, { id: "counter-2", type: "component", name: "StockCounter" }];
  const elements = [orders, { ...stock, items }, events, { id: "loud", type: "database", name: "EVENTS" }];
  const { folder, page } = await openProject({ ...project, elements });
  const before = textIn(folder);
  await startLine(page, "events");
  await enter(page, "-> events");
  await page.getByRole("alert").getByText("A relation links two boxes, and this one would go from events to itself.").waitFor();
  await line(page).fill("-> Events");
  await preview(page, "2 boxes are named Events. Choose one: EVENTS.");
  await line(page).fill("");
  await box(page, BOXES.counter).first().focus();
  await line(page).fill("-> stock-api StockCounter");
  await preview(page, "2 boxes are named stock-api StockCounter. Choose one: stock-api StockCounter (id counter-2).");
  expect(await suggestions(page).allInnerTexts()).toEqual(["-> stock-api StockCounter (id counter-2)"]);
  // It can also be the start of the names of its items.
  await line(page).fill("");
  await box(page, BOXES.orders).focus();
  await line(page).fill("-> orders-api");
  await expect.poll(() => suggestions(page).allInnerTexts()).toEqual(["-> orders-api POST /orders", "-> orders-api OrderService"]);
  expect(textIn(folder)).toBe(before);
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
  ["asks", "status: change", `"status" is for a box, and ${ABOUT_ASKS}`],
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

test("a relation with an item of a collapsed system is shown, and one that stays inside opens it", async () => {
  const layout = { orders: { x: 0, y: 0, collapsed: true }, stock: { x: 600, y: 0, collapsed: true }, events: { x: 600, y: 300 } };
  const { folder, page } = await openProject({ ...project, layout });
  const collapsed = "System orders-api, build, collapsed";
  await box(page, collapsed).focus();
  await page.keyboard.press("Enter");
  // The other system stays closed, because its arrow can be seen from outside.
  await enter(page, "-> stock-api GET /stock/{sku}");
  await box(page, "Relation from orders-api to stock-api GET /stock/{sku}").waitFor();
  await expect.poll(() => relationsIn(folder)).toHaveLength(1);
  expect(JSON.parse(textIn(folder)).layout).toEqual(layout);

  await page.keyboard.press("Escape");
  await enter(page, "-> orders-api OrderService");
  await box(page, BOXES.service).waitFor();
  await box(page, "Relation from orders-api to orders-api OrderService").waitFor();
  await line(page, "Quick text for relation orders-api -> orders-api OrderService").waitFor();
  await expect.poll(() => JSON.parse(textIn(folder)).layout.orders).toEqual({ x: 0, y: 0 });
});

test("a system that was collapsed while an item of it was being linked opens to show the relation", async () => {
  const { folder, page } = await openProject();
  await page.getByRole("button", { name: "Link two boxes" }).click();
  await box(page, BOXES.service).click();
  await page.getByText("From OrderService: choose the box where it goes.").waitFor();
  await box(page, BOXES.orders).focus();
  await page.keyboard.press("Space");
  const collapsed = box(page, "System orders-api, build, collapsed");
  await collapsed.click();
  await page.getByRole("group", { name: "Relation from orders-api OrderService to orders-api", exact: true }).waitFor();
  await box(page, BOXES.service).waitFor();
  await expect.poll(() => relationsIn(folder)).toEqual([{ id: "service-orders", from: "service", to: "orders" }]);
  await page.keyboard.press("ControlOrMeta+z");
  await collapsed.waitFor();
  await expect.poll(() => relationsIn(folder) ?? []).toEqual([]);
});

test("a new relation is brought into view", async () => {
  const layout = { orders: { x: 0, y: 0 }, stock: { x: 4000, y: 3000 }, events: { x: 0, y: 400 } };
  const { page } = await openProject({ ...project, layout });
  await box(page, BOXES.orders).focus();
  for (let count = 0; count < 12; count++) await page.getByRole("button", { name: "Zoom In" }).click();
  await startLine(page, "service");
  await enter(page, "-> stock-api GET /stock/{sku}");
  await expect
    .poll(async () => {
      const area = (await page.getByRole("main").boundingBox())!;
      const arrow = (await box(page, ARROWS.asks).boundingBox())!;
      return arrow.x >= area.x && arrow.x + arrow.width <= area.x + area.width && arrow.y + arrow.height <= area.y + area.height;
    })
    .toBe(true);
});

/** From the dot at the border of a box to another place, with the mouse still down. */
async function dragFrom(page: Page, name: string, to: { x: number; y: number }) {
  await box(page, name).hover({ position: { x: 20, y: 12 } });
  const { x, y, width, height } = (await box(page, name).getByTitle("Drag to another box to link them").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
}

/** A place in a box where there is no item. */
async function placeIn(page: Page, name: string) {
  const { x, y } = (await box(page, name).boundingBox())!;
  return { x: x + 30, y: y + 12 };
}

const spread = { orders: { x: 0, y: 0 }, stock: { x: 500, y: 0 }, events: { x: 500, y: 320 } };

test.each<[from: Id, to: Id, about: string]>([
  ["service", "get-stock", "orders-api OrderService -> stock-api GET /stock/{sku}"],
  ["orders", "stock", "orders-api -> stock-api"],
  ["events", "counter", "events -> stock-api StockCounter"],
  ["create", "service", "orders-api POST /orders -> orders-api OrderService"],
  ["orders", "service", "orders-api -> orders-api OrderService"],
])("dragging from one box to another creates the relation: %s to %s", async (from, to, about) => {
  const { folder, page } = await openProject({ ...project, layout: spread });
  await dragFrom(page, BOXES[from], await placeIn(page, BOXES[to]));
  expect(relationsIn(folder)).toBeUndefined();
  await page.mouse.up();
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from, to }]);
  // No box has moved.
  expect(JSON.parse(textIn(folder)).layout).toEqual(spread);
  // Selected, and ready for its data.
  await page.getByRole("complementary", { name: `Fields of relation ${about}` }).waitFor();
  await expect.poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')")).toMatch(/^Relation from /);
  await page.keyboard.press("Enter");
  await enter(page, "timeout: 1 s");
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from, to, timeout: "1 s" }]);
});

test("the drawing stays still while a line is dragged near its border, and only the wheel moves it", async () => {
  const { folder, page } = await openProject({ ...project, layout: spread });
  const area = (await page.getByRole("main").boundingBox())!;
  const place = async () => (await box(page, BOXES.service).boundingBox())!;
  const before = await place();
  await dragFrom(page, BOXES.service, { x: area.x + area.width / 2, y: area.y + 10 });
  await page.waitForTimeout(150); // A view that follows the mouse would move at each frame.
  expect(await place()).toEqual(before);

  // How a box out of sight is reached, without leaving the line.
  await page.mouse.wheel(0, 60);
  await expect.poll(async () => (await place()).y).toBeLessThan(before.y - 20);
  const to = await placeIn(page, BOXES.counter);
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from: "service", to: "counter" }]);
});

test("a line dropped on nothing, or back where it comes from, creates nothing", async () => {
  const { folder, page } = await openProject({ ...project, layout: spread });
  const before = textIn(folder);
  const area = (await page.getByRole("main").boundingBox())!;
  const empty = { x: area.x + area.width / 2, y: area.y + 10 };
  const fields = (await page.getByRole("complementary").boundingBox())!;
  const panel = { x: fields.x + 60, y: fields.y + 100 };
  // The system around an item is what the mouse passes over on the way out.
  for (const place of [empty, panel, await placeIn(page, BOXES.service), await placeIn(page, BOXES.orders)]) {
    await dragFrom(page, BOXES.service, place);
    await page.mouse.up();
  }
  // A click on the dot is not a drag.
  await box(page, BOXES.service).getByTitle("Drag to another box to link them").click();
  await box(page, BOXES.stock).getByTitle("Drag to another box to link them").click({ force: true });
  await page.waitForLoadState("networkidle");
  expect(textIn(folder)).toBe(before);
  // Dragging by the title still moves the box.
  const { x, y } = await placeIn(page, BOXES.stock);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => JSON.parse(textIn(folder)).layout.stock.x).toBeGreaterThan(500);
  expect(relationsIn(folder)).toBeUndefined();
});

test("a line typed for a relation survives a refused save, a conflict and a stopped server", async () => {
  const { folder, page, stop } = await openProject(linked);
  await box(page, ARROWS.asks).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("timeout: 1 s");
  const [asks, ...others] = linked.relations;
  const outside = { ...linked, objective: "Vender", relations: [{ ...asks, timeout: "9 s" }, ...others] };
  const putBack = breakFile(folder, "test.boxspec.json");
  await page.keyboard.press("Enter");
  const conflict = page.getByRole("alert", { name: "The file was changed outside this page." });
  await conflict.getByText("Set timeout of relation OrderService -> GET /stock/{sku} to 1 s.").waitFor();
  await page.keyboard.type("case: sku sem estoque: pedido recusado");
  await page.keyboard.press("Enter");
  expect(await typed(page)).toBe("case: sku sem estoque: pedido recusado");
  putBack(JSON.stringify(outside, null, 2));
  await conflict.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("banner").getByTitle("Vender").waitFor();
  await line(page, /^Quick text for relation orders-api OrderService/).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => relationsIn(folder)[0].scenarios).toHaveLength(2);

  await stop();
  await enter(page, "async");
  await page.getByRole("alert", { name: "This change is not saved." }).getByText("Set sync of relation OrderService -> GET /stock/{sku} to false.").waitFor();
  await enter(page, "note: um");
  expect(await typed(page)).toBe("note: um");
});

test("a line typed for a relation that did not reach the file is not applied to anything else", async () => {
  const { folder, page } = await openProject();
  await startLine(page, "service");
  await page.keyboard.type("-> events");
  const elements = project.elements.filter(({ id }) => id !== "events");
  const outside = { ...project, objective: "Vender", elements };
  const putBack = breakFile(folder, "test.boxspec.json");
  await page.keyboard.press("Enter");
  const conflict = page.getByRole("alert", { name: "The file was changed outside this page." });
  await conflict.getByText("Added relation orders-api OrderService -> events.").waitFor();
  await page.keyboard.type("note: um");
  putBack(JSON.stringify(outside, null, 2));
  await conflict.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("banner").getByTitle("Vender").waitFor();
  await line(page).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("What this line was about is not in the drawing now.").waitFor();
  expect(await typed(page)).toBe("note: um");
  expect(textIn(folder)).toBe(JSON.stringify(outside, null, 2));
});

test("a line dragged after the server stopped creates nothing more", async () => {
  const { folder, page, stop } = await openProject({ ...project, layout: spread });
  const before = textIn(folder);
  await stop();
  await startLine(page, "service");
  await enter(page, "note: um");
  await page.getByRole("alert", { name: "This change is not saved." }).waitFor();
  await dragFrom(page, BOXES.service, await placeIn(page, BOXES.stock));
  await page.mouse.up();
  expect(await page.getByRole("group", { name: /^Relation from / }).count()).toBe(0);
  expect(textIn(folder)).toBe(before);
});

/** Goes on with Tab until the keyboard is at the box or button. */
async function tabTo(page: Page, name: string) {
  for (let count = 0; count < 80; count++) {
    const label = "(document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent)";
    if ((await page.evaluate(label)) === name) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${name}`);
}

test("two systems and their integration can be described with the keyboard only", async () => {
  const folder = tempFolder();
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const up = () => page.keyboard.press("Escape");
  // The line has the keyboard from the start, and nothing else is needed.
  await enter(page, "stock-api: Go", "repo: stock-api", "status: change");
  await enter(page, "GET /stock/{sku}", "in: sku string*", "out: available integer*", "err: 404: sku desconhecido", "auth: API key");
  await up();
  await up();
  await enter(page, "queue events: RabbitMQ", "topic order.created: order_id string*");
  await up();
  await enter(page, "orders-api: Python, FastAPI", "repo: orders-api");
  await enter(page, "POST /orders", "in: sku string*, coupon string?", "out: order_id string*", "err: 409: sem estoque", "auth: Bearer JWT");
  await up();
  await enter(page, "OrderService: valida estoque");
  // One relation after the other, from the same box.
  await page.keyboard.type("-> get");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await enter(page, "", "protocol: HTTP/JSON", "sync", "timeout: 1 s", "fail: recusa com 503");
  await enter(page, "case: sku com estoque: pedido criado", "case: stock-api fora do ar: pedido recusado", "note: um sku por vez");
  await up();
  await enter(page, "-> events", "protocol: AMQP", "async", "fail: tenta de novo", "? guarda por quanto tempo?");
  await tabTo(page, BOXES.events);
  await page.keyboard.press("Enter");
  await enter(page, "owner: orders-api");
  await expect.poll(() => textIn(folder)).toContain('"owner": "orders-api"');

  const orderId = { name: "order_id", type: "string", required: true };
  const equivalent = tempFolder();
  writeDiagram(equivalent, {
    formatVersion: 1,
    name: "test",
    elements: [
      {
        id: "a",
        type: "system",
        name: "stock-api",
        status: "change",
        stack: "Go",
        repository: "stock-api",
        items: [
          {
            id: "b",
            type: "endpoint",
            name: "GET /stock/{sku}",
            input: [{ name: "sku", type: "string", required: true }],
            output: [{ name: "available", type: "integer", required: true }],
            errors: ["404: sku desconhecido"],
            authentication: "API key",
          },
        ],
      },
      { id: "c", type: "queue", name: "events", technology: "RabbitMQ", owner: "d", topics: [{ name: "order.created", fields: [orderId] }] },
      {
        id: "d",
        type: "system",
        name: "orders-api",
        stack: "Python, FastAPI",
        repository: "orders-api",
        items: [
          {
            id: "e",
            type: "endpoint",
            name: "POST /orders",
            input: [{ name: "sku", type: "string", required: true }, { name: "coupon", type: "string", required: false }],
            output: [orderId],
            errors: ["409: sem estoque"],
            authentication: "Bearer JWT",
          },
          { id: "f", type: "component", name: "OrderService", responsibility: "valida estoque" },
        ],
      },
    ],
    relations: [
      {
        id: "g",
        from: "f",
        to: "b",
        protocol: "HTTP/JSON",
        sync: true,
        timeout: "1 s",
        onFailure: "recusa com 503",
        scenarios: ["sku com estoque: pedido criado", "stock-api fora do ar: pedido recusado"],
        notes: ["um sku por vez"],
      },
      { id: "h", from: "f", to: "c", protocol: "AMQP", sync: false, onFailure: "tenta de novo", questions: ["guarda por quanto tempo?"] },
    ],
  });
  expect(boxspec(equivalent, "export", "test.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  const files = filesIn(join(equivalent, "export"));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await tabTo(page, "Copy");
  await page.keyboard.press("Enter");
  for (const [button, file] of [
    ["Copy stock-api", "systems/stock-api.md"],
    ["Copy orders-api", "systems/orders-api.md"],
    ["Copy overview", "overview.md"],
    ["Copy integration", "integration.md"],
  ] as const) {
    await page.evaluate("navigator.clipboard.writeText('')");
    await tabTo(page, button);
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate("navigator.clipboard.readText()"), { message: file }).toBe(files[file]);
  }
  expect(files["integration.md"]).toContain("  - stock-api fora do ar: pedido recusado\n");
});

test("a relation is drawn between the places where the picture says that it touches the boxes", async () => {
  const relations = [["create", "stock"], ["stock", "service"], ["orders", "events"], ["create", "service"], ["counter", "create"]];
  const layout = { orders: { x: 0, y: 0 }, stock: { x: 600, y: 40 }, events: { x: 20, y: 400 } };
  const diagram = { ...project, relations: relations.map(([from, to], index) => ({ id: `r${index}`, from: from!, to: to! })), layout };
  const { page } = await openProject(diagram);
  const { arrows } = pictureOf(JSON.parse(JSON.stringify(diagram)));
  const drawn = await page.locator(".arrow:not(.flow) .react-flow__edge-path").evaluateAll((paths: SVGPathElement[]) =>
    paths.map((path) => [path.getPointAtLength(0), path.getPointAtLength(path.getTotalLength())].map(({ x, y }) => ({ x, y }))),
  );
  expect(drawn.length).toBe(5);
  for (const [index, { from, to }] of arrows.entries()) {
    for (const [end, place] of [from, to].entries()) {
      const { x, y } = drawn[index]![end]!;
      expect(Math.hypot(x - place.x, y - place.y)).toBeLessThan(1);
    }
  }
});
