import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { boxspec, filesIn, ordersFolder, readInRepo, tempFolder, writeDiagram } from "../cli.js";
import { openCanvas, openDecisions } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** Where a line is typed. Its name says what the line is about. */
const line = (page: Page, about: string | RegExp = /^Quick text/) => page.getByRole("textbox", { name: about });
const textIn = (folder: string) => readFileSync(join(folder, "test.boxspec.json"), "utf8");

/** Something of each kind. */
const shop = {
  formatVersion: 1,
  name: "Test",
  elements: [
    {
      id: "shop",
      type: "system",
      name: "shop",
      items: [
        { id: "buy", type: "endpoint", name: "POST /buy", errors: ["404: sku desconhecido"] },
        { id: "find", type: "tool", name: "find_orders" },
        { id: "part", type: "component", name: "Part" },
        { id: "shop-db", type: "database", name: "shop-db" },
        { id: "jobs", type: "queue", name: "jobs", topics: [{ name: "job.done" }] },
      ],
    },
    { id: "rates", type: "database", name: "rates" },
    { id: "events", type: "queue", name: "events" },
  ],
};
const BOXES = {
  shop: "System shop, build",
  buy: "Endpoint POST /buy of shop, build",
  find: "Tool find_orders of shop, build",
  part: "Component Part of shop, build",
  "shop-db": "Database shop-db of shop, build",
  jobs: "Queue jobs of shop, build",
  rates: "Shared database rates, build",
  events: "Shared queue events, build",
};
type Id = keyof typeof BOXES;

async function openShop(diagram: object = shop) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page, stop } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page, stop };
}

/** Goes to the line of a box, or of the drawing. */
async function startLine(page: Page, id?: Id) {
  if (id) await box(page, BOXES[id]).click({ position: { x: 20, y: 12 } });
  await page.keyboard.press("Enter");
}

/** An element of the file, with the items of every system. */
function elementIn(folder: string, find: (element: any) => boolean): any {
  const { elements } = JSON.parse(textIn(folder));
  return elements.flatMap((element: any) => [element, ...(element.items ?? [])]).find(find);
}

test.each<[text: string, created: object]>([
  ["orders-api: Python, FastAPI", { id: "orders-api", type: "system", name: "orders-api", stack: "Python, FastAPI" }],
  ["db prices: PostgreSQL", { id: "prices", type: "database", name: "prices", technology: "PostgreSQL" }],
  ["queue mail: RabbitMQ", { id: "mail", type: "queue", name: "mail", technology: "RabbitMQ" }],
  ["web", { id: "web", type: "system", name: "web" }],
])("typed in the drawing, %s creates it", async (text, created) => {
  const { folder, page } = await openShop();
  await startLine(page);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements.at(-1)).toEqual(created);
});

test.each<[text: string, created: object]>([
  ["POST /orders", { id: "post-orders", type: "endpoint", name: "POST /orders" }],
  ["endpoint Quote: gRPC", { id: "quote", type: "endpoint", name: "Quote", protocol: "gRPC" }],
  [
    "OrderService: valida: estoque",
    { id: "orderservice", type: "component", name: "OrderService", responsibility: "valida: estoque" },
  ],
  ["PATCH manager: aplica patches", { id: "patch-manager", type: "component", name: "PATCH manager", responsibility: "aplica patches" }],
  ["tool list_orders: busca pedidos", { id: "list-orders", type: "tool", name: "list_orders", description: "busca pedidos" }],
  ["db orders-db: PostgreSQL", { id: "orders-db", type: "database", name: "orders-db", technology: "PostgreSQL" }],
  ["queue mail: Redis", { id: "mail", type: "queue", name: "mail", technology: "Redis" }],
])("typed in a system, %s creates the item", async (text, created) => {
  const { folder, page } = await openShop();
  await startLine(page, "shop");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements[0].items.at(-1)).toEqual(created);
});

const required = { name: "order_id", type: "string", required: true };

test.each<[about: Id, text: string, field: string, value: unknown]>([
  ["shop", "stack: Python, FastAPI", "stack", "Python, FastAPI"],
  ["shop", "repo: orders", "repository", "orders"],
  [
    "buy",
    "in: sku string*, coupon string?, note",
    "input",
    [{ name: "sku", type: "string", required: true }, { name: "coupon", type: "string", required: false }, { name: "note" }],
  ],
  ["find", "in: tags map<string, int>*, page ?", "input", [{ name: "tags", type: "map<string, int>", required: true }, { name: "page", required: false }]],
  ["find", "in: tags map<string, list<int>>*, id", "input", [{ name: "tags", type: "map<string, list<int>>", required: true }, { name: "id" }]],
  ["buy", "out: order_id string*", "output", [required]],
  ["find", "out: n/a", "output", { notApplicable: true }],
  ["buy", "err: 409: sem estoque", "errors", ["404: sku desconhecido", "409: sem estoque"]],
  ["buy", "auth: Bearer JWT", "authentication", "Bearer JWT"],
  ["buy", "auth: n/a", "authentication", { notApplicable: true }],
  ["shop-db", "entities: orders, coupons", "entities", ["orders", "coupons"]],
  ["rates", "entities: rates", "entities", ["rates"]],
  ["events", "topic order.created: order_id string*", "topics", [{ name: "order.created", fields: [required] }]],
  ["jobs", "topic job.done: order_id string*", "topics", [{ name: "job.done", fields: [required] }]],
  ["rates", "owner: shop", "owner", "shop"],
  ["shop", "req p95: 300 ms", "requirements", [{ name: "p95", value: "300 ms" }]],
  ["buy", "req p95: 300 ms", "requirements", [{ name: "p95", value: "300 ms" }]],
  ["shop", "kind: worker", "kind", "worker"],
  ["part", "kind: cálculo de frete", "kind", "cálculo de frete"],
  ["shop", "status: change", "status", "change"],
  ["part", "status: change", "status", "change"],
  ["events", "status: existing", "status", "existing"],
  ["part", "note: só em dias úteis", "notes", ["só em dias úteis"]],
  ["find", "? inclui cancelados?", "questions", ["inclui cancelados?"]],
])("typed in %s, %s is recorded", async (about, text, field, value) => {
  const { folder, page } = await openShop();
  await startLine(page, about);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === about)[field]).toEqual(value);
});

/** What the page says that Enter will do, or why it cannot. */
const preview = (page: Page, text: string | RegExp) => page.locator("#quick-text-preview").getByText(text).waitFor();
/** What was typed and is still in the line. */
const typed = (page: Page) => line(page).inputValue();

test("the preview says what Enter will do", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "shop");
  await line(page, "Quick text for system shop").waitFor();
  await page.keyboard.type("POST /orders");
  await preview(page, /^Add endpoint POST \/orders$/);
  await line(page).fill("OrderService: valida estoque");
  await preview(page, "Add component OrderService, with responsibility valida estoque");
  await startLine(page, "buy");
  await line(page).fill("in: sku string*, coupon string?, note");
  await preview(page, "Set input of POST /buy to sku string (required), coupon string (optional), note");
  // What goes away is shown.
  await line(page).fill("err: n/a");
  await preview(page, "Change errors of POST /buy from 404: sku desconhecido to not applicable");
  await startLine(page, "jobs");
  await line(page).fill("topic job.done: id");
  await preview(page, "Change topic job.done of jobs from no fields to id");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
});

test.each<[about: Id | undefined, text: string, reason: string]>([
  ["buy", "entities: x", '"entities" is for a database, and POST /buy is an endpoint.'],
  ["rates", "owner: nobody", "No system is named nobody. There is: shop."],
  ["shop", "repo: n/a", '"repo" cannot be "n/a". Write its value, or leave it out.'],
  ["shop", "entities: x", '"entities" is for a database, and shop is a system.'],
  ["shop-db", "owner: shop", '"owner" is for a shared database or a shared queue or a shared dataset or a shared model registry or a shared vector store, and shop-db is a database.'],
  ["shop", "stack:", 'Write a value after "stack:".'],
  ["shop", "db: PostgreSQL", 'Write a name after "db", such as "db name: value".'],
  ["shop", "post /orders", "Write the method in capital letters: POST /orders"],
  ["shop", "POST orders", 'Write the route after POST, starting with "/".'],
  ["part", "OrderService: valida", "A component takes only lines that start with kind:, status:, note:, step, -> or ?."],
  ["part", "status: done", "status of Part: Unknown status. Use one of: build, change, existing."],
  ["buy", "-> event", "No box is named event. There is: events."],
  ["buy", "timeout: 1 s", '"timeout" is for a relation, and POST /buy is an endpoint.'],
  ["buy", "kind: api", '"kind" is for a system or a component, and POST /buy is an endpoint.'],
  ["part", "kind: n/a", '"kind" cannot be "n/a". Write its value, or leave it out.'],
  [undefined, "kind: worker", '"kind" is for a system or a component, and this line is about the drawing.'],
  [undefined, "POST /orders", "An endpoint goes in a system. Select the system first."],
  [undefined, "stack: Go", '"stack" is for a system, and this line is about the drawing.'],
  [undefined, "Shop: Go", "name of Shop: This gives the same export file as name of shop. Rename one of them."],
])("a line that cannot be applied stays with the reason: in %s, %s", async (about, text, reason) => {
  const { folder, page } = await openShop();
  await startLine(page, about);
  await page.keyboard.type(text);
  await preview(page, reason);
  expect(await line(page).getAttribute("aria-invalid")).toBe("false"); // It may only be unfinished.
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText(reason).waitFor();
  expect(await typed(page)).toBe(text);
  expect(await line(page).getAttribute("aria-invalid")).toBe("true");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
});

test("work that nobody would see in an existing system is refused in plain words", async () => {
  const { folder, page } = await openShop({
    ...shop,
    elements: [{ id: "shop", type: "system", name: "shop", status: "existing", items: [{ id: "a", type: "component", name: "Part" }] }],
  });
  const before = textIn(folder);
  await box(page, "Component Part of shop, existing").click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("status: build");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("An existing system gets no file, so nobody would see this work. Set status of shop to change, or this one to existing.").waitFor();
  expect(await typed(page)).toBe("status: build");
  expect(textIn(folder)).toBe(before);
});

test("a requirement, an error and a note are added to what is there, and a requirement of the same name is replaced", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "buy");
  for (const text of ["req p95: 300 ms", "req rps: 50", "req P95: 200 ms", "note: um", "note: dois", "err: 409: sem estoque"]) {
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  }
  await expect.poll(() => elementIn(folder, ({ id }) => id === "buy")).toEqual({
    ...shop.elements[0]!.items![0],
    requirements: [{ name: "P95", value: "200 ms" }, { name: "rps", value: "50" }],
    notes: ["um", "dois"],
    errors: ["404: sku desconhecido", "409: sem estoque"],
  });
});

const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();

/** Puts text in the line as the clipboard does, all at once. */
async function paste(page: Page, text: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((copied) => (globalThis as any).navigator.clipboard.writeText(copied), text);
  await page.keyboard.press("ControlOrMeta+v");
}

test("several pasted lines are applied in order and stop at the first problem", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "shop");
  await paste(page, "POST /orders\n\nOrderService: valida estoque\nentities: x\nrepo: orders\n");
  // All of it can be seen before Enter.
  await preview(page, "Add endpoint POST /orders");
  await preview(page, "Add component OrderService, with responsibility valida estoque");
  await preview(page, '"entities" is for a database, and shop is a system.');
  await page.keyboard.press("Enter");
  await status(page, /^Added endpoint POST \/orders to shop\. Added component OrderService/);
  await page.getByRole("alert").getByText('"entities" is for a database').waitFor();
  expect(await typed(page)).toBe("entities: x\nrepo: orders\n");
  const [system] = JSON.parse(textIn(folder)).elements;
  expect(system.items.slice(5).map(({ name }: { name: string }) => name)).toEqual(["POST /orders", "OrderService"]);
  expect(system).not.toHaveProperty("repository");

  // Corrected, the rest goes on in the same place.
  await line(page).fill("stack: Go\nrepo: orders\n");
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements[0]).toMatchObject({ stack: "Go", repository: "orders" });
  expect(await typed(page)).toBe("");
});

test("several lines can be typed and applied together", async () => {
  const { folder, page } = await openShop();
  await startLine(page);
  await page.keyboard.type("web: React");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("api: Go");
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements.slice(3)).toMatchObject([
    { type: "system", name: "web", stack: "React" },
    { type: "system", name: "api", stack: "Go" },
  ]);
  await line(page, "Quick text for the drawing").waitFor();
});

test("a whole system can be described with the keyboard only", async () => {
  const folder = tempFolder();
  const { page } = await openCanvas(folder, "test.boxspec.json");
  // The line has the keyboard from the start, and goes to each new box. Escape goes up to what has it.
  const enter = async (...texts: string[]) => {
    for (const text of texts) {
      await page.keyboard.type(text);
      await page.keyboard.press("Enter");
    }
  };
  const up = () => page.keyboard.press("Escape");
  await enter("orders-api: Python, FastAPI", "repo: orders", "req p95: 300 ms", "note: só em dias úteis");
  await enter("POST /orders", "in: sku string*, coupon string?", "out: order_id string*", "err: 409: sem estoque", "auth: Bearer JWT");
  await up();
  await enter("OrderService: valida estoque");
  await up();
  await enter("tool find_orders: busca pedidos", "in: page number?", "out: n/a", "? inclui cancelados?");
  await up();
  await enter("db orders-db: PostgreSQL", "entities: orders, coupons");
  await up();
  await up();
  await enter("queue events: RabbitMQ", "topic order.created: order_id string*", "owner: orders-api");
  await expect.poll(() => textIn(folder)).toContain('"owner": "orders-api"');

  const id = { name: "order_id", type: "string", required: true };
  const equivalent = tempFolder();
  writeDiagram(equivalent, {
    formatVersion: 1,
    name: "test",
    elements: [
      {
        id: "a",
        type: "system",
        name: "orders-api",
        stack: "Python, FastAPI",
        repository: "orders",
        requirements: [{ name: "p95", value: "300 ms" }],
        notes: ["só em dias úteis"],
        items: [
          {
            id: "b",
            type: "endpoint",
            name: "POST /orders",
            input: [{ name: "sku", type: "string", required: true }, { name: "coupon", type: "string", required: false }],
            output: [id],
            errors: ["409: sem estoque"],
            authentication: "Bearer JWT",
          },
          { id: "c", type: "component", name: "OrderService", responsibility: "valida estoque" },
          {
            id: "d",
            type: "tool",
            name: "find_orders",
            description: "busca pedidos",
            input: [{ name: "page", type: "number", required: false }],
            output: { notApplicable: true },
            questions: ["inclui cancelados?"],
          },
          { id: "e", type: "database", name: "orders-db", technology: "PostgreSQL", entities: ["orders", "coupons"] },
        ],
      },
      { id: "f", type: "queue", name: "events", technology: "RabbitMQ", owner: "a", topics: [{ name: "order.created", fields: [id] }] },
    ],
  });
  for (const place of [folder, equivalent]) {
    expect(boxspec(place, "export", "test.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  }
  const [typedFiles, writtenFiles] = [folder, equivalent].map((place) => filesIn(join(place, "export")));
  expect(typedFiles!["systems/orders-api.md"]).toBe(writtenFiles!["systems/orders-api.md"]);
  expect(typedFiles).toEqual(writtenFiles);
});

test("accents typed with a composition do not submit the line", async () => {
  const { folder, page } = await openShop();
  await startLine(page);
  await page.keyboard.type("caf");
  const keyboard = await page.context().newCDPSession(page);
  await keyboard.send("Input.imeSetComposition", { text: "é", selectionStart: 1, selectionEnd: 1 });
  await page.keyboard.press("Enter"); // It accepts the letter.
  await page.keyboard.press("Escape");
  await line(page, "Quick text for the drawing").waitFor();
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
  await keyboard.send("Input.insertText", { text: "é" });
  expect(await typed(page)).toBe("café");
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements.at(-1).name).toBe("café");
});

test("the keys that change a box do nothing to it while a line is typed", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "shop");
  await page.keyboard.type("two words");
  for (const key of ["F2", "Space", "Delete", "Backspace", "ControlOrMeta+z"]) await page.keyboard.press(key);
  await line(page, "Quick text for system shop").waitFor();
  expect(await page.getByRole("textbox", { name: "New name" }).count()).toBe(0);
  await page.waitForLoadState("networkidle");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
});

test("what is being typed survives a reload after an outside change", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "buy");
  await page.keyboard.type("err: 409: sem estoque");
  const outside = { ...shop, objective: "Vender" };
  writeDiagram(folder, outside);
  await page.keyboard.press("Enter");
  const conflict = page.getByRole("alert", { name: "The file was changed outside this page." });
  await conflict.getByText("Set errors of endpoint POST /buy").waitFor();

  // Another line cannot go in now, and stays.
  await page.keyboard.type("auth: Bearer JWT");
  await preview(page, "Nothing can be changed until the problem above is solved. This text stays here.");
  await page.keyboard.press("Enter");
  expect(await typed(page)).toBe("auth: Bearer JWT");
  expect(textIn(folder)).toBe(JSON.stringify(outside, null, 2));

  await conflict.getByRole("button", { name: "Reload" }).click();
  await page.getByText("Vender").waitFor();
  await page.getByRole("alert", { name: "This change is not in the file." }).getByText("Set errors of endpoint POST /buy").waitFor();
  expect(await typed(page)).toBe("auth: Bearer JWT");
  await startLine(page);
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === "buy")).toMatchObject({ authentication: "Bearer JWT" });
});

test("what is being typed can still be copied when the file becomes invalid", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "buy");
  await page.keyboard.type("auth: Bearer JWT");
  writeDiagram(folder, "{");
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("heading", { name: "test.boxspec.json has 1 error" }).waitFor();
  const unsaved = page.getByRole("alert", { name: "This change is not in the file." });
  await unsaved.getByText("Typed for endpoint POST /buy of shop: auth: Bearer JWT").waitFor();
  await unsaved.getByRole("button", { name: "Copy" }).waitFor();
});

test("when the server stops, the applied line and the one being typed are kept", async () => {
  const { page, stop } = await openShop();
  await stop();
  await startLine(page, "shop");
  await page.keyboard.type("POST /orders");
  await page.keyboard.press("Enter");
  const alert = page.getByRole("alert", { name: "This change is not saved." });
  await alert.getByText("Added endpoint POST /orders to shop.").waitFor();
  await page.keyboard.type("in: sku");
  await page.keyboard.press("Enter");
  expect(await typed(page)).toBe("in: sku");
  await alert.getByRole("button", { name: "Reload" }).click();
  await alert.getByText("Added endpoint POST /orders to shop.").waitFor();
  expect(await typed(page)).toBe("in: sku");
});

test("the browser asks before it closes the page with a line that was not applied", async () => {
  const { page } = await openShop();
  await startLine(page);
  await page.keyboard.type("web: React");
  const question = page.waitForEvent("dialog");
  const leaving = page.reload().catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await leaving;
  expect(await typed(page)).toBe("web: React");
});

test("a line typed for a box that is gone is not applied to anything else", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "events");
  await page.keyboard.type("note: guarda por 7 dias");
  const outside = { ...shop, elements: shop.elements.slice(0, 2) };
  writeDiagram(folder, outside);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("button", { name: "Reload" }).click();
  await box(page, BOXES.events).waitFor({ state: "hidden" });
  expect(await typed(page)).toBe("note: guarda por 7 dias");
  await line(page).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("What this line was about is not in the drawing now. Select what it is for, or press Esc for the drawing.").waitFor();
  expect(textIn(folder)).toBe(JSON.stringify(outside, null, 2));
  await page.keyboard.press("Escape");
  await line(page, "Quick text for the drawing").waitFor();
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).notes).toEqual(["guarda por 7 dias"]);
});

test("a line is not applied to a box of another system that got the same id outside", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "part");
  await page.keyboard.type("note: um");
  const [system, ...others] = shop.elements;
  const outside = { ...shop, elements: [{ ...system, name: "stock", id: "stock" }, ...others] };
  writeDiagram(folder, outside);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("button", { name: "Reload" }).click();
  await box(page, "System stock, build").waitFor();
  await line(page).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("What this line was about is not in the drawing now.").waitFor();
  expect(textIn(folder)).toBe(JSON.stringify(outside, null, 2));
  // Selected again, it is what the author wants.
  await box(page, "Component Part of stock, build").click();
  await page.keyboard.press("Enter");
  await line(page, "Quick text for component Part of stock").waitFor();
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === "part").notes).toEqual(["um"]);
});

test("an item typed in a collapsed system is shown and selected", async () => {
  const { folder, page } = await openShop({ ...shop, layout: { shop: { x: 0, y: 0, collapsed: true } } });
  await box(page, "System shop, build, collapsed").click({ position: { x: 20, y: 12 } });
  await page.keyboard.press("Enter");
  await page.keyboard.type("POST /orders");
  await page.keyboard.press("Enter");
  await box(page, "Endpoint POST /orders of shop, build").waitFor();
  await line(page, "Quick text for endpoint POST /orders").waitFor();
  await expect.poll(() => JSON.parse(textIn(folder)).layout.shop).toEqual({ x: 0, y: 0 });
});

/** The whole box can be seen. */
async function expectInView(page: Page, name: string) {
  await expect
    .poll(async () => {
      const area = (await page.getByRole("main").boundingBox())!;
      const { x, y, width, height } = (await box(page, name).boundingBox())!;
      return x >= area.x && y >= area.y && x + width <= area.x + area.width && y + height <= area.y + area.height;
    })
    .toBe(true);
}

test("a new box is brought into view", async () => {
  const { page } = await openShop({ ...shop, layout: { shop: { x: 0, y: 0 }, rates: { x: 0, y: 5000 }, events: { x: 0, y: 5200 } } });
  await box(page, BOXES.shop).focus(); // It brings the box to the middle, and what is below stays far.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  for (let count = 0; count < 12; count++) await page.getByRole("button", { name: "Zoom In" }).click();
  await startLine(page);
  await line(page).focus();
  await page.keyboard.type("web: React");
  await page.keyboard.press("Enter");
  await expectInView(page, "System web, build");
});

test("a new box is all in view when the list of open decisions grows with it", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await openDecisions(page);
  await box(page, "System orders-api, build, project Loja").click({ position: { x: 20, y: 12 } });
  await page.keyboard.press("Enter");
  await page.keyboard.type("POST /refunds");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "8 open decisions" }).waitFor();
  await expectInView(page, "Endpoint POST /refunds of orders-api, build");
});

test("suggestions complete the line, with the owners by name", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "rates");
  const suggestions = page.getByRole("group", { name: "Suggestions" }).getByRole("button");
  await expect.poll(() => suggestions.allInnerTexts()).toEqual(["entities:", "owner:", "status:", "project:", "note:", "step", "->", "?"]);
  await page.keyboard.type("ow");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect.poll(() => suggestions.allInnerTexts()).toEqual(["owner: shop", "owner: n/a"]);
  await page.keyboard.type("sh");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  expect(await typed(page)).toBe("owner: shop");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === "rates").owner).toBe("shop");
});

test("the known kinds are suggested, and the one that goes away is shown", async () => {
  const { folder, page } = await openShop();
  await startLine(page, "part");
  await page.keyboard.type("kind: ");
  const suggestions = page.getByRole("group", { name: "Suggestions" }).getByRole("button");
  await expect.poll(() => suggestions.allInnerTexts()).toEqual(["api", "worker", "dag", "frontend", "agent"].map((kind) => `kind: ${kind}`));
  await page.keyboard.type("w");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  expect(await typed(page)).toBe("kind: worker");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === "part").kind).toBe("worker");
  await page.keyboard.type("kind: cron");
  await preview(page, "Change kind of Part from worker to cron");
});

test("a system that is already named kind can still be described and linked", async () => {
  const { folder, page } = await openShop({ ...shop, elements: [...shop.elements, { id: "kind", type: "system", name: "kind" }] });
  await box(page, "System kind, build").click({ position: { x: 20, y: 12 } });
  await page.keyboard.press("Enter");
  await page.keyboard.type("kind: api");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === "kind")).toEqual({ id: "kind", type: "system", name: "kind", kind: "api" });
  await startLine(page, "part");
  await page.keyboard.type("-> kind");
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).relations).toMatchObject([{ from: "part", to: "kind" }]);
});

test("the preview shows a note that goes away, and which of two systems will be the owner", async () => {
  const system = (id: string) => ({ id, type: "system", name: "pay", status: "existing" });
  const events = { ...shop.elements[2], status: "existing", topics: [{ name: "paid", fields: [{ name: "id", note: "da Stripe" }] }] };
  const { page } = await openShop({ ...shop, elements: [system("pay"), system("pay-2"), events] });
  await box(page, "Shared queue events, existing").click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("topic paid: id string");
  await preview(page, "Change topic paid of events from id [da Stripe] to id string");
  await line(page).fill("owner: pay");
  await preview(page, "Set owner of events to pay (id pay)");
});

test("an owner whose name is not enough is chosen by id", async () => {
  const system = (id: string) => ({ id, type: "system", name: "pay", status: "existing" });
  const { folder, page } = await openShop({ ...shop, elements: [system("pay-1"), system("pay-2"), { ...shop.elements[1], status: "existing" }] });
  await box(page, "Shared database rates, existing").click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("owner: pay");
  await preview(page, "2 systems are named pay. Write the id of one of them: pay-1, pay-2.");
  await line(page).fill("owner: pay-2");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementIn(folder, ({ id }) => id === "rates").owner).toBe("pay-2");
});

test("after a box is removed, the line is for the drawing", async () => {
  const { folder, page } = await openShop();
  await box(page, BOXES.events).click();
  await page.keyboard.press("Delete");
  await status(page, "Removed queue events.");
  await line(page, "Quick text for the drawing").click();
  await page.keyboard.type("web: React");
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements.at(-1).name).toBe("web");
});

test("the list of shortcuts is one click away and has the same lines as the guide", async () => {
  const { page } = await openShop();
  await page.getByRole("button", { name: "Shortcuts" }).click();
  const dialog = page.getByRole("dialog", { name: "Shortcuts" });
  const examples = await dialog.getByRole("table", { name: "Quick text" }).locator("code").allInnerTexts();
  const keys = await dialog.getByRole("table", { name: "Keys" }).locator("kbd").allInnerTexts();
  expect(keys).toEqual(expect.arrayContaining(["Enter", "Shift+Enter", "Esc", "F2", "Space", "Delete"]));

  const section = readInRepo("docs/guia-do-formato.md").split("\n### Texto rápido\n")[1]!.split("\n#")[0]!;
  const rows = section.split("\n").filter((row) => row.startsWith("|")).slice(2);
  // The second column has what is typed.
  expect(rows.flatMap((row) => [...row.split(" | ")[1]!.matchAll(/`([^`]+)`/g)].map(([, code]) => code))).toEqual(examples);
  expect(examples).toHaveLength(36);

  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  expect(await page.evaluate("document.activeElement.textContent")).toBe("Shortcuts");
});

test("the quick text and the panel work on the same box, and an outside change loses neither", async () => {
  const folder = tempFolder();
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.keyboard.type("api: Go");
  await page.keyboard.press("Enter");
  // From the line to the fields of the new system, and back by its box.
  await page.keyboard.press("F4");
  const stack = page.getByRole("complementary", { name: "Fields of system api" }).getByLabel("Stack", { exact: true });
  expect(await stack.inputValue()).toBe("Go");
  await stack.fill("Go, Gin");
  await page.keyboard.press("F4");
  await status(page, "Set stack of system api to Go, Gin.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("stack: Go, Echo");
  await preview(page, "Change stack of api from Go, Gin to Go, Echo");
  await page.keyboard.press("Enter");
  await expect.poll(() => stack.inputValue()).toBe("Go, Echo");
  await status(page, "Set stack of system api to Go, Echo."); // The page shows it before the file has it.

  // Something typed in both. The field is still being typed, so it is not saved yet.
  await page.keyboard.type("repo: api-go");
  await stack.fill("Go, Chi");
  const outside = { ...JSON.parse(textIn(folder)), objective: "Vender" };
  writeDiagram(folder, outside);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("banner").getByText("Vender").waitFor();
  await page.getByRole("alert", { name: "This change is not in the file." }).getByText("Set stack of system api to Go, Chi.").waitFor();
  expect(await typed(page)).toBe("repo: api-go");
  expect(textIn(folder)).toBe(JSON.stringify(outside, null, 2));
  await line(page, "Quick text for system api").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).elements[0]).toMatchObject({ stack: "Go, Echo", repository: "api-go" });
});

test("a line for a selected relation changes it", async () => {
  const relations = [{ id: "link", from: "buy", to: "events" }];
  const { folder, page } = await openShop({ ...shop, relations });
  await box(page, "Relation from shop POST /buy to events").focus();
  await page.keyboard.press("Enter");
  await line(page, "Quick text for relation shop POST /buy -> events").waitFor();
  await page.keyboard.type("timeout: 1 s");
  await page.keyboard.press("Enter");
  await expect.poll(() => JSON.parse(textIn(folder)).relations).toEqual([{ ...relations[0], timeout: "1 s" }]);
});
