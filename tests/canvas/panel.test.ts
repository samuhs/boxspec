import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, test } from "vitest";
import { ordersExample, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { publishedSchema } from "../published-schema.js";
import { openCanvas } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** What the page says about the last change. */
const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();
/** The panel with the fields of what is selected. */
const panel = (page: Page, of: string) => page.getByRole("complementary", { name: `Fields of ${of}`, exact: true });
const select = (page: Page, name: string) => box(page, name).click({ position: { x: 20, y: 12 } });

/** Like an author does, by going to the list first. */
const choose = async (list: Locator, option: string) => {
  await list.focus();
  await list.selectOption(option);
};

const ORDERS = "System orders-api, build";
const STOCK = "System stock-api, change";
const ordersText = readFileSync(join(ordersExample, "orders.boxspec.json"), "utf8");
const ordersIn = (folder: string) => readFileSync(join(folder, "orders.boxspec.json"), "utf8");

test("a field is saved when the author leaves it, as one step to undo", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, STOCK);
  const stack = panel(page, "system stock-api").getByLabel("Stack", { exact: true });
  expect(await stack.inputValue()).toBe("Go");
  await stack.fill("");
  await stack.pressSequentially("Rust, Axum");
  expect(ordersIn(folder)).toBe(ordersText);
  await page.keyboard.press("Tab");
  await status(page, "Set stack of system stock-api to Rust, Axum.");
  expect(ordersIn(folder)).toBe(ordersText.replace('"stack": "Go"', '"stack": "Rust, Axum"'));
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => stack.inputValue()).toBe("Go");
  expect(ordersIn(folder)).toBe(ordersText);

  // Empty means not defined, and the open decision comes back.
  await stack.fill(" ");
  await page.keyboard.press("Enter");
  await status(page, "Cleared stack of system stock-api.");
  await page.getByRole("list", { name: "Open decisions" }).getByText("stock-api: stack not defined").waitFor();
  expect(ordersIn(folder)).toBe(ordersText.replace('      "stack": "Go",\n', ""));
});

/** What the panel leaves to other parts of the page. */
const NOT_IN_PANEL = ["id", "type", "formatVersion", "items", "elements", "relations", "layout"];

const everyType = {
  formatVersion: 1,
  name: "Test",
  elements: [
    {
      id: "api",
      type: "system",
      name: "api",
      items: [
        { id: "e", type: "endpoint", name: "GET /x" },
        { id: "c", type: "component", name: "Part" },
        { id: "t", type: "tool", name: "find" },
        { id: "d", type: "database", name: "db" },
        { id: "q", type: "queue", name: "jobs" },
      ],
    },
    { id: "sd", type: "database", name: "rates" },
    { id: "sq", type: "queue", name: "events" },
  ],
  relations: [{ id: "r", from: "e", to: "sd" }],
};

test("the panel can edit every field of the format", async () => {
  const schema = JSON.parse(publishedSchema);
  const resolve = (part: any): any => (part.$ref ? { ...resolve(schema.$defs[part.$ref.split("/").at(-1)]), ...part } : part);
  const folder = tempFolder();
  writeDiagram(folder, everyType);
  const { page } = await openCanvas(folder, "test.boxspec.json");

  /** Every field of an object of the format has a control, also in the entries of its lists. */
  const check = async (fields: Locator, properties: object, nameOf: (field: string) => string) => {
    for (const [field, property] of Object.entries(properties)) {
      if (NOT_IN_PANEL.includes(field) && nameOf("") === "") continue;
      const name = nameOf(field);
      const options = property.anyOf ?? [property];
      const isNotApplicable = (option: any) => option.$ref?.endsWith("/notApplicable");
      if (options.some(isNotApplicable)) await fields.getByRole("checkbox", { name: `${name} n/a`, exact: true }).waitFor();
      const value = options.find((option: any) => !isNotApplicable(option));
      if (!value) continue;
      const entry = value.type === "array" ? resolve(value.items) : undefined;
      if (!entry || value.items.$ref?.endsWith("/line")) {
        // One control, such as one line of text for each entity.
        await fields.getByLabel(name, { exact: true }).waitFor();
        continue;
      }
      await fields.getByRole("button", { name: `Add to ${name}`, exact: true }).click();
      if (entry.properties) await check(fields, entry.properties, (inner) => `${name} 1 ${inner}`);
      else await fields.getByLabel(`${name} 1`, { exact: true }).waitFor();
    }
  };
  const words = (field: string) => field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  const label = (field: string) => words(field).replace(/^./, (letter) => letter.toUpperCase());

  /** And no more than that: "not applicable" is only where the format accepts it. */
  const checkMarks = async (fields: Locator, properties: object) => {
    const marked = Object.entries(properties)
      .filter(([, property]) => (property.anyOf ?? [property]).some((option: any) => option.$ref?.endsWith("/notApplicable")))
      .map(([field]) => `${label(field)} n/a`);
    const shown = await fields.getByRole("checkbox").evaluateAll((marks) => marks.map((mark) => mark.getAttribute("aria-label")));
    expect(shown.sort()).toEqual(marked.sort());
  };

  await check(panel(page, "the diagram"), schema.properties, label);
  const types: [definition: string, boxName: string, title: string][] = [
    ["system", "System api, build", "system api"],
    ["endpoint", "Endpoint GET /x of api, build", "endpoint GET /x"],
    ["component", "Component Part of api, build", "component Part"],
    ["tool", "Tool find of api, build", "tool find"],
    ["database", "Database db of api, build", "database db"],
    ["queue", "Queue jobs of api, build", "queue jobs"],
    ["sharedDatabase", "Shared database rates, build", "database rates"],
    ["sharedQueue", "Shared queue events, build", "queue events"],
    ["relation", "Relation from api GET /x to rates", "relation api GET /x -> rates"],
  ];
  for (const [definition, boxName, title] of types) {
    if (definition === "relation") await box(page, boxName).focus();
    else await select(page, boxName);
    await check(panel(page, title), schema.$defs[definition].properties, label);
    await checkMarks(panel(page, title), schema.$defs[definition].properties);
  }
});

test("each kind of field is saved as the format expects", async () => {
  const folder = tempFolder();
  const known = { name: "sku", type: "string ", required: true, note: "min 1" };
  const diagram: any = structuredClone(everyType);
  diagram.elements[0].items[0].input = [known];
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const saved = () => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8"));

  await select(page, "Endpoint GET /x of api, build");
  let fields = panel(page, "endpoint GET /x");
  // Enter goes on to the next entry, and nothing is saved before the list is left.
  await fields.getByLabel("Input 1 name", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(" coupon ");
  await page.keyboard.press("Tab");
  await page.keyboard.type("string");
  await choose(fields.getByLabel("Input 2 required", { exact: true }), "optional");
  await fields.getByRole("button", { name: "Add to Input", exact: true }).click();
  expect(saved()).toEqual(diagram);
  await fields.getByLabel("Errors", { exact: true }).fill("404: unknown\n\n 409: sold out ");
  await status(page, /^Set input of endpoint GET \/x to /);
  await choose(fields.getByLabel("Status", { exact: true }), "change");
  await status(page, "Set status of endpoint GET /x to change.");
  expect(saved().elements[0].items[0]).toEqual({
    ...diagram.elements[0].items[0],
    // What was already there stays as it was, and an entry with nothing is left out.
    input: [known, { name: "coupon", type: "string", required: false }],
    errors: ["404: unknown", "409: sold out"],
    status: "change",
  });
  await fields.getByRole("button", { name: "Delete Input 1", exact: true }).click();
  await expect.poll(() => saved().elements[0].items[0].input).toEqual([{ name: "coupon", type: "string", required: false }]);
  await fields.getByRole("button", { name: "Delete Input 1", exact: true }).click();
  await status(page, "Cleared input of endpoint GET /x.");
  expect(saved().elements[0].items[0]).not.toHaveProperty("input");

  await select(page, "Shared queue events, build");
  fields = panel(page, "queue events");
  await fields.getByRole("button", { name: "Add to Topics", exact: true }).click();
  await page.keyboard.type("order.created");
  await fields.getByRole("button", { name: "Add to Topics 1 fields", exact: true }).click();
  await page.keyboard.type("order_id");
  await choose(fields.getByLabel("Owner", { exact: true }), "api");
  await status(page, "Set owner of queue events to api.");
  expect(saved().elements[2]).toMatchObject({
    topics: [{ name: "order.created", fields: [{ name: "order_id" }] }],
    owner: "api",
  });

  await box(page, "Relation from api GET /x to rates").focus();
  fields = panel(page, "relation api GET /x -> rates");
  await choose(fields.getByLabel("Sync", { exact: true }), "async");
  await fields.getByLabel("Scenarios", { exact: true }).fill("known: price\nunknown: 404");
  await choose(fields.getByLabel("To", { exact: true }), "events");
  await status(page, "Set to of relation GET /x -> rates to sq.");
  expect(saved().relations).toEqual([
    { id: "r", from: "e", to: "sq", sync: false, scenarios: ["known: price", "unknown: 404"] },
  ]);
});

test("a field can be marked as not applicable and back", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, "Endpoint POST /orders of orders-api, build");
  const fields = panel(page, "endpoint POST /orders");
  const mark = fields.getByRole("checkbox", { name: "Authentication n/a" });
  const control = fields.getByLabel("Authentication", { exact: true });
  expect(await mark.isChecked()).toBe(false);
  await mark.click();
  await status(page, 'Set authentication of endpoint POST /orders to {"notApplicable":true}.');
  await control.waitFor({ state: "hidden" });
  expect(JSON.parse(ordersIn(folder)).elements[0].items[0].authentication).toEqual({ notApplicable: true });

  await mark.click();
  await status(page, "Cleared authentication of endpoint POST /orders.");
  await page.getByText("orders-api POST /orders: authentication not defined").waitFor();
  expect(await control.inputValue()).toBe("");
  // What the mark replaced is one step away.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => mark.isChecked()).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => control.isVisible()).toBe(true);
  expect(await control.inputValue()).toBe("Bearer JWT");
  expect(ordersIn(folder)).toBe(ordersText);
});

test("notes and questions keep their line breaks", async () => {
  const folder = tempFolder();
  const system = { id: "a", type: "system", name: "api", notes: ["one\r\ntwo", "other"] };
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [system] });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const saved = () => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements[0];
  await select(page, "System api, build");
  const fields = panel(page, "system api");
  await fields.getByRole("button", { name: "Add to Questions" }).click();
  await page.keyboard.type("first");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("  second");

  // The file had its own kind of line break, and the caret stays where the author types.
  const note = fields.getByLabel("Notes 1", { exact: true });
  expect(await note.inputValue()).toBe("one\ntwo");
  await note.focus();
  await note.evaluate((area) => (area as unknown as { setSelectionRange(start: number, end: number): void }).setSelectionRange(3, 3));
  await page.keyboard.press("Enter");
  await page.keyboard.type("and a half");
  await page.keyboard.press("Tab");
  await fields.getByLabel("Name", { exact: true }).focus();
  await expect.poll(saved).toEqual({
    ...system,
    notes: ["one\r\nand a half\r\ntwo", "other"],
    questions: ["first\n\n  second"],
  });
});

test("clicking an open decision opens its field", async () => {
  const folder = ordersFolder();
  const diagram = JSON.parse(ordersText);
  const [orders, stock] = diagram.elements;
  diagram.questions = ["quem paga o frete?"];
  delete stock.stack;
  delete orders.items[0].input;
  orders.items[3].questions = ["uma?", "duas\nlinhas?"];
  diagram.relations[3].protocol = "gRPC";
  diagram.elements.push({ id: "events", type: "queue", name: "events" });
  // The box of an item is not in the drawing while its system is collapsed.
  diagram.layout["orders-api"].collapsed = true;
  writeDiagram(folder, diagram, "orders.boxspec.json");
  const before = ordersIn(folder);
  const { page } = await openCanvas(folder);
  const list = page.getByRole("list", { name: "Open decisions" });
  const focused = () => page.evaluate("document.activeElement.getAttribute('aria-label')");

  const expected: [decision: string, title: string, control: string][] = [
    ["Author's question: quem paga o frete?", "the diagram", "Questions 1"],
    ["orders-api POST /orders: input not defined", "endpoint POST /orders", "Add to Input"],
    ["orders-api GET /orders/{order_id}: error responses not defined", "endpoint GET /orders/{order_id}", "Errors"],
    ["Author's question about orders-api OrderService: uma?", "component OrderService", "Questions 1"],
    ["Author's question about orders-api OrderService:\nduas\nlinhas?", "component OrderService", "Questions 2"],
    ["stock-api: stack not defined", "system stock-api", "Stack"],
    ["events: technology not defined", "queue events", "Technology"],
    ["events: owner not defined", "queue events", "Owner"],
    [
      'orders-api OrderService -> stock-api GET /stock/{sku}: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint',
      "relation orders-api OrderService -> stock-api GET /stock/{sku}",
      "Protocol",
    ],
    ["stock-api -> orders-api: destination endpoint not defined", "relation stock-api -> orders-api", "To"],
    ["stock-api -> orders-api: failure behavior not defined", "relation stock-api -> orders-api", "On failure"],
    [
      "Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?",
      "relation stock-api -> orders-api",
      "Questions 1",
    ],
  ];
  expect(await list.getByRole("listitem").allInnerTexts()).toEqual(expected.map(([decision]) => decision));
  for (const [index, [, title, control]] of expected.entries()) {
    await list.getByRole("button").nth(index).click();
    await panel(page, title).waitFor();
    await expect.poll(focused).toBe(control);
  }
  expect(ordersIn(folder)).toBe(before);
});
