import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page, Route } from "playwright";
import { expect, test } from "vitest";
import { boxspec, defaultOrdersExport, filesIn, ordersExample, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { breakFile, newPage, openCanvas } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** What the page says about the last change. */
const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();

const ORDERS = "System orders-api, build, project Loja";
const STOCK = "System stock-api, change, project Estoque";
const ordersText = readFileSync(join(ordersExample, "orders.boxspec.json"), "utf8");
const ordersIn = (folder: string) => readFileSync(join(folder, "orders.boxspec.json"), "utf8");

/** Selects a box and gives it another name, without waiting for the result. */
async function rename(page: Page, name: string, newName: string) {
  await box(page, name).click({ position: { x: 20, y: 12 } });
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "New name" }).fill(newName);
  await page.keyboard.press("Enter");
}

/** Drags a box by its heading, in pixels of the screen. */
async function drag(page: Page, name: string, x: number, y: number) {
  const { x: left, y: top } = (await box(page, name).boundingBox())!;
  await page.mouse.move(left + 20, top + 12);
  await page.mouse.down();
  await page.mouse.move(left + 22, top + 12); // The box leaves from where the drag is noticed.
  await page.mouse.move(left + 22 + x, top + 12 + y, { steps: 3 });
  await page.mouse.up();
}

test("moving a box changes only the layout, and the export stays the same", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const before = (await box(page, STOCK).boundingBox())!;
  await drag(page, STOCK, 60, 90);
  await status(page, /^Moved system stock-api to /);

  const after = (await box(page, STOCK).boundingBox())!;
  expect([after.x - before.x, after.y - before.y].map(Math.round)).toEqual([60, 90]);
  // One line of the file, in the style that it had.
  const position = /"stock-api": \{ "x": (\d+), "y": (\d+) \}/;
  const [, x, y] = position.exec(ordersIn(folder))!;
  expect(Number(x)).toBeGreaterThan(480);
  expect(Number(y)).toBeGreaterThan(80);
  expect(ordersIn(folder)).toBe(ordersText.replace(position, `"stock-api": { "x": ${x}, "y": ${y} }`));

  await page.reload();
  await box(page, STOCK).waitFor();
  boxspec(folder, "export", "orders.boxspec.json");
  expect(filesIn(join(folder, "export"))).toEqual(defaultOrdersExport());
});

test("an edit changes only its own lines", async () => {
  const folder = ordersFolder();
  const path = join(folder, "orders.boxspec.json");
  const text = `\uFEFF${ordersText.trimEnd().replace(/^ +/gm, (spaces) => "\t".repeat(spaces.length / 2)).replaceAll("\n", "\r\n")}`;
  writeFileSync(path, text);
  const { page } = await openCanvas(folder);
  await rename(page, ORDERS, 'Pedidos "web"');
  await status(page, 'Renamed system orders-api to Pedidos "web".');
  await box(page, 'System Pedidos "web", build, project Loja').waitFor();
  // Only the name: the id is the same, and so are the tabs, the line breaks and the mark at the start.
  const name = '"type": "system",\r\n\t\t\t"name": ';
  expect(text).toContain(`${name}"orders-api"`);
  expect(readFileSync(path, "utf8")).toBe(text.replace(`${name}"orders-api"`, `${name}"Pedidos \\"web\\""`));
});

test("removing a system also removes its items and relations and clears its ownership", async () => {
  const folder = ordersFolder();
  const path = join(folder, "orders.boxspec.json");
  const { shapes, flows, ...diagram } = JSON.parse(ordersText);
  for (const { id } of shapes) delete diagram.layout[id];
  diagram.elements.push({ id: "events", type: "queue", name: "events", owner: "orders-api" });
  diagram.relations.push({ id: "events-link", from: "stock-api", to: "events" });
  writeDiagram(folder, diagram, "orders.boxspec.json");
  const before = readFileSync(path);

  const { page } = await openCanvas(folder);
  await box(page, ORDERS).click({ position: { x: 20, y: 12 } });
  await page.getByRole("button", { name: "Remove" }).click();
  await status(page, "Removed system orders-api, 5 items and 5 relations. Cleared the owner of events.");
  await box(page, ORDERS).waitFor({ state: "hidden" });
  await box(page, STOCK).waitFor();

  const [, stock, { owner, ...events }] = diagram.elements;
  const { loja, estoque } = diagram.layout; // The frames of the projects stay.
  expect(readFileSync(path, "utf8")).toBe(
    JSON.stringify(
      {
        ...diagram,
        elements: [stock, events],
        relations: diagram.relations.filter(({ id }: { id: string }) =>
          ["get-uses-counter", "counter-reads-stock", "events-link"].includes(id),
        ),
        layout: { loja, estoque, "stock-api": diagram.layout["stock-api"] },
      },
      null,
      2,
    ),
  );

  await page.getByRole("button", { name: "Undo removal" }).click();
  await box(page, ORDERS).waitFor();
  expect(readFileSync(path).equals(before)).toBe(true);
});

test("an edit that would make the diagram invalid is refused with the reason", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await rename(page, STOCK, "Orders API");
  const name = page.getByRole("textbox", { name: "New name" });
  await page
    .getByRole("alert")
    .getByText("name of Orders API: This gives the same export file as name of orders-api. Rename one of them.")
    .waitFor();
  // The name stays there to be corrected, whatever the author does next.
  expect(await name.inputValue()).toBe("Orders API");
  await box(page, ORDERS).click({ position: { x: 20, y: 12 } });
  expect(await name.inputValue()).toBe("Orders API");
  expect(ordersIn(folder)).toBe(ordersText);

  await name.fill(" ");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("This is empty. Write a value.").waitFor();

  await name.fill("inventory-api");
  await page.keyboard.press("Enter");
  await status(page, "Renamed system stock-api to inventory-api.");
  expect(ordersIn(folder)).toBe(ordersText.replace('"name": "stock-api"', '"name": "inventory-api"'));
});

test("a file changed outside is never overwritten", async () => {
  const folder = ordersFolder();
  const path = join(folder, "orders.boxspec.json");
  const { page } = await openCanvas(folder);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await rename(page, STOCK, "inventory-api");
  await status(page, /^Renamed/);

  const outside = ordersText.replace('"stack": "Go"', '"stack": "Rust"').replace('"name": "orders-api"', '"name": "shop-api"');
  await page.route("**/api/diagram", (route) => route.abort()); // The page has not heard of it when the author goes on.
  writeFileSync(path, outside);
  await rename(page, ORDERS, "sales-api");
  const alert = page.getByRole("alert", { name: "The file was changed outside this page." });
  await alert.getByText("Renamed system orders-api to sales-api.").waitFor();
  expect(readFileSync(path, "utf8")).toBe(outside);
  // The change is still in the drawing, but nothing else can be changed.
  await box(page, "System sales-api, build, project Loja").waitFor();
  expect(await page.getByRole("button", { name: "Undo" }).isDisabled()).toBe(true);
  expect(await page.getByRole("button", { name: "Rename" }).isDisabled()).toBe(true);

  await alert.getByRole("button", { name: "Copy" }).click();
  await alert.getByText("Copied.").waitFor();
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe("Renamed system orders-api to sales-api.");

  await page.unroute("**/api/diagram");
  await alert.getByRole("button", { name: "Reload" }).click();
  await box(page, STOCK).getByText("Rust").waitFor();
  await box(page, "System shop-api, build, project Loja").waitFor();
  // It can still be copied after that, until the author says otherwise.
  const unsaved = page.getByRole("alert", { name: "This change is not in the file." });
  await unsaved.getByText("Renamed system orders-api to sales-api.").waitFor();
  await unsaved.getByRole("button", { name: "Discard" }).click();
  await unsaved.waitFor({ state: "hidden" });

  // What came from outside is the last step of the history.
  await page.getByRole("button", { name: "Undo" }).click();
  await box(page, "System inventory-api, change, project Estoque").waitFor();
  expect(ordersIn(folder)).toBe(ordersText.replace('"name": "stock-api"', '"name": "inventory-api"'));
});

test("focusing the page notices a change made outside", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const focus = () => page.evaluate("dispatchEvent(new Event('focus'))");
  await box(page, STOCK).waitFor();
  await focus();
  expect(await page.getByRole("alert").count()).toBe(0);

  writeFileSync(join(folder, "orders.boxspec.json"), ordersText.replace('"stack": "Go"', '"stack": "Rust"'));
  await focus();
  await box(page, STOCK).getByText("Rust").waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("a change made outside while another one is being saved is noticed", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  // The file is written, and the page has not heard of it yet.
  let answer = () => {};
  const isHeld = new Promise<void>((resolve) => (answer = resolve));
  let written = () => {};
  const isWritten = new Promise<void>((resolve) => (written = resolve));
  await page.route("**/api/operations", async (route) => {
    const response = await route.fetch();
    written();
    await isHeld;
    await route.fulfill({ response });
  });
  await rename(page, STOCK, "inventory-api");
  await isWritten;
  const outside = ordersIn(folder).replace('"stack": "Go"', '"stack": "Rust"');
  writeFileSync(join(folder, "orders.boxspec.json"), outside);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  answer();
  await box(page, "System inventory-api, change, project Estoque").getByText("Rust").waitFor();
  expect(ordersIn(folder)).toBe(outside);
});

test("a second tab gets the conflict instead of overwriting", async () => {
  const folder = ordersFolder();
  const { page, url } = await openCanvas(folder);
  const other = await newPage();
  await other.goto(url);
  await box(other, STOCK).waitFor();
  const isDeaf = (route: Route) => route.abort(); // It has not heard of what the first one does.
  await other.route("**/api/diagram", isDeaf);

  await rename(page, STOCK, "inventory-api");
  await status(page, /^Renamed/);
  const saved = ordersIn(folder);
  await rename(other, STOCK, "warehouse-api");
  const alert = other.getByRole("alert", { name: "The file was changed outside this page." });
  await alert.getByText("Renamed system stock-api to warehouse-api.").waitFor();
  expect(ordersIn(folder)).toBe(saved);

  // Undoing in this tab does not take back what the other one did either.
  await other.unroute("**/api/diagram");
  await alert.getByRole("button", { name: "Reload" }).click();
  await box(other, "System inventory-api, change, project Estoque").waitFor();
  await page.route("**/api/diagram", isDeaf);
  await rename(other, ORDERS, "sales-api");
  await status(other, /^Renamed/);
  const newer = ordersIn(folder);
  await page.getByRole("button", { name: "Undo" }).click();
  await status(page, "The file changed outside this page before that, so nothing was undone.");
  await box(page, "System sales-api, build, project Loja").waitFor();
  expect(ordersIn(folder)).toBe(newer);
});

// Whoever runs as root can write everywhere.
const hasPermissions = process.platform !== "win32" && process.getuid?.() !== 0;

test.skipIf(!hasPermissions)("a symbolic link stays a link, and a read-only folder shows why it was not saved", async () => {
  const folder = tempFolder();
  const shared = join(folder, "shared");
  mkdirSync(shared);
  const real = join(shared, "real.json");
  writeFileSync(real, ordersText);
  chmodSync(real, 0o664);
  symlinkSync(join("shared", "real.json"), join(folder, "orders.boxspec.json"));

  const { page } = await openCanvas(folder);
  await rename(page, STOCK, "inventory-api");
  await status(page, /^Renamed/);
  const saved = ordersText.replace('"name": "stock-api"', '"name": "inventory-api"');
  expect(lstatSync(join(folder, "orders.boxspec.json")).isSymbolicLink()).toBe(true);
  expect(readFileSync(real, "utf8")).toBe(saved);
  expect((statSync(real).mode & 0o777).toString(8)).toBe("664");
  expect(readdirSync(shared)).toEqual(["real.json"]);

  chmodSync(shared, 0o555);
  try {
    await rename(page, ORDERS, "sales-api");
    const alert = page.getByRole("alert", { name: "This change is not saved." });
    await alert.getByText("Renamed system orders-api to sales-api.").waitFor();
    await alert.getByText("Cannot save orders.boxspec.json: its folder does not allow changes. Check its permissions.").waitFor();
    expect(readFileSync(real, "utf8")).toBe(saved);

    // A read-only file, in a folder that would allow to replace it.
    chmodSync(shared, 0o755);
    chmodSync(real, 0o444);
    await alert.getByRole("button", { name: "Try again" }).click();
    await alert.getByText("Cannot save orders.boxspec.json: the file is read-only. Check its permissions.").waitFor();
    expect(readFileSync(real, "utf8")).toBe(saved);

    chmodSync(real, 0o644);
    await alert.getByRole("button", { name: "Try again" }).click();
    await status(page, "Renamed system orders-api to sales-api.");
    expect(readFileSync(real, "utf8")).toContain('"name": "sales-api"');
  } finally {
    chmodSync(shared, 0o755);
  }
});

test("when the server stops, the page says so and keeps the unsaved change", async () => {
  const folder = ordersFolder();
  const { page, stop } = await openCanvas(folder);
  await box(page, STOCK).waitFor();
  await stop();
  await rename(page, STOCK, "inventory-api");
  const alert = page.getByRole("alert", { name: "This change is not saved." });
  await alert.getByText("Open BoxSpec is not running. Start it again in the terminal and open its new address.").waitFor();
  await alert.getByText("Renamed system stock-api to inventory-api.").waitFor();
  await box(page, "System inventory-api, change, project Estoque").waitFor();
  expect(await page.getByRole("button", { name: "Undo" }).isDisabled()).toBe(true);

  // A reload that fails does not take the change away.
  await alert.getByRole("button", { name: "Reload" }).click();
  await alert.getByText("Renamed system stock-api to inventory-api.").waitFor();
  await box(page, "System inventory-api, change, project Estoque").waitFor();
  expect(ordersIn(folder)).toBe(ordersText);

  // Neither does closing the page by mistake.
  const question = page.waitForEvent("dialog");
  const leaving = page.reload().catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await leaving;
  await alert.waitFor();
});

test("boxes can be selected, renamed, collapsed and removed with the keyboard only", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await box(page, STOCK).waitFor();
  const press = (...keys: string[]) => keys.reduce((before, key) => before.then(() => page.keyboard.press(key)), Promise.resolve());
  /** Goes on with Tab until the keyboard is at the box. */
  const goTo = async (name: string) => {
    for (let count = 0; count < 60; count++) {
      if ((await page.evaluate("document.activeElement.getAttribute('aria-label')")) === name) return;
      await press("Tab");
    }
    throw new Error(`Tab does not reach ${name}`);
  };

  await goTo(STOCK);
  await press("ArrowRight", "ArrowDown"); // Only the mouse moves boxes.
  await press("F2");
  await page.keyboard.type("inventory-api");
  await press("Enter");
  await status(page, "Renamed system stock-api to inventory-api.");
  const renamed = ordersText.replace('"name": "stock-api"', '"name": "inventory-api"');
  expect(ordersIn(folder)).toBe(renamed);

  // The keyboard is back at the box.
  await press("F2");
  await page.keyboard.type("another");
  await press("Escape", "Space");
  await status(page, "Collapsed system inventory-api.");
  const collapsed = renamed.replace('{ "x": 480, "y": 80 }', '{ "x": 480, "y": 80, "collapsed": true }');
  expect(ordersIn(folder)).toBe(collapsed);
  await box(page, "System inventory-api, change, collapsed, project Estoque").getByText("3 items").waitFor();
  await box(page, "Component StockCounter of inventory-api, change").waitFor({ state: "hidden" });
  // Relations with what is inside go to the system; those that stay inside are not seen.
  expect(await page.getByRole("group", { name: /^Relation from / }).count()).toBe(5);
  await box(page, "Relation from orders-api OrderService to inventory-api GET /stock/{sku}").waitFor();

  await press("Space");
  await status(page, "Expanded system inventory-api.");
  expect(ordersIn(folder)).toBe(renamed);

  await goTo("Component StockCounter of inventory-api, change");
  await press("Delete");
  await status(page, "Removed component StockCounter and 2 relations.");
  const removed = ordersIn(folder);
  await press("Enter"); // The keyboard is at the button that undoes it.
  await box(page, "Component StockCounter of inventory-api, change").waitFor();
  await expect.poll(() => ordersIn(folder)).toBe(renamed);

  await press("ControlOrMeta+Shift+z");
  await status(page, "Redid the last undone change.");
  expect(ordersIn(folder)).toBe(removed);
  await press("ControlOrMeta+z");
  await expect.poll(() => ordersIn(folder)).toBe(renamed);
  await press("ControlOrMeta+z", "ControlOrMeta+z", "ControlOrMeta+z");
  await expect.poll(() => ordersIn(folder)).toBe(ordersText);
});

test("moving one box keeps the others where they were", async () => {
  const folder = ordersFolder();
  const { layout, shapes, flows, ...diagram } = JSON.parse(ordersText);
  diagram.elements.push({ id: "2024", type: "queue", name: "events" });
  writeDiagram(folder, diagram, "orders.boxspec.json");
  const { page } = await openCanvas(folder);
  const queue = "Shared queue events, build";
  const places = async () => [await box(page, ORDERS).boundingBox(), await box(page, queue).boundingBox()];
  const before = await places();
  await drag(page, STOCK, 40, 60); // Still in the frame of its project.
  await status(page, /^Moved system stock-api to \d+, \d+\. Saved the place of 3 boxes and 2 projects\.$/);
  expect(await places()).toEqual(before);
  expect(Object.keys(JSON.parse(ordersIn(folder)).layout).sort()).toEqual(["2024", "estoque", "loja", "orders-api", "stock-api"]);
  // Only its heading moves a system, and a click moves nothing.
  const saved = ordersIn(folder);
  await box(page, ORDERS).click({ position: { x: 20, y: 12 } });
  await page.getByRole("button", { name: "Rename" }).waitFor();
  expect(ordersIn(folder)).toBe(saved);
});

test("changes made while another one is being saved are saved after it", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/operations", async (route) => {
    await held;
    await route.continue();
  });
  await rename(page, STOCK, "inventory-api");
  await rename(page, "System inventory-api, change, project Estoque", "warehouse-api");
  await rename(page, ORDERS, "sales-api");
  await status(page, "Saving…");
  await box(page, "System warehouse-api, change, project Estoque").waitFor();
  expect(ordersIn(folder)).toBe(ordersText);
  release();
  await status(page, "Renamed system orders-api to sales-api.");
  const saved = ordersText
    .replace('"name": "stock-api"', '"name": "warehouse-api"')
    .replace('"name": "orders-api"', '"name": "sales-api"');
  expect(ordersIn(folder)).toBe(saved);
});

test("a name being typed is not lost when the file changes outside", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await rename(page, STOCK, "Orders API"); // Refused, so it is still being typed.
  await page.getByRole("alert").getByText("Rename one of them.").waitFor();
  const { layout, shapes, flows, projects, ...outside } = JSON.parse(ordersText);
  writeDiagram(folder, { ...outside, elements: [], relations: [] }, "orders.boxspec.json");
  await page.getByText("This diagram is empty.").waitFor();
  const unsaved = page.getByRole("alert", { name: "This change is not in the file." });
  await unsaved.getByText("Renamed system stock-api to Orders API.").waitFor();
});

test("a file that became invalid shows its errors and what was not saved", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await box(page, STOCK).waitFor();
  writeFileSync(join(folder, "orders.boxspec.json"), "{");
  await rename(page, STOCK, "inventory-api");
  await page.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("heading", { name: "orders.boxspec.json has 1 error" }).waitFor();
  await page.getByRole("alert").getByText("Renamed system stock-api to inventory-api.").waitFor();
  expect(ordersIn(folder)).toBe("{");
});

test("a slow removal does not take the keyboard from a name being typed", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/operations", async (route) => {
    await held;
    await route.continue();
  });
  await box(page, "Component StockCounter of stock-api, change").click();
  await page.keyboard.press("Delete");
  await box(page, STOCK).click({ position: { x: 20, y: 12 } });
  await page.keyboard.press("F2");
  await page.keyboard.type("inven");
  release();
  await page.getByRole("button", { name: "Undo removal" }).waitFor();
  await page.keyboard.type("tory-api");
  await page.keyboard.press("Enter");
  await status(page, "Renamed system stock-api to inventory-api.");
});

test("a change that was written, but whose answer was lost, is not shown as a conflict", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await page.route(
    "**/api/operations",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await rename(page, STOCK, "inventory-api");
  const alert = page.getByRole("alert", { name: "This change is not saved." });
  await alert.getByRole("button", { name: "Try again" }).click();
  await status(page, "Renamed system stock-api to inventory-api.");
  expect(await page.getByRole("alert").count()).toBe(0);
  expect(ordersIn(folder)).toBe(ordersText.replace('"name": "stock-api"', '"name": "inventory-api"'));
});

test("collapsing does not change the position that the author wrote", async () => {
  const folder = ordersFolder();
  const text = ordersText.replace('{ "x": 480, "y": 80 }', '{ "x": 480.4, "y": 80.6 }');
  writeFileSync(join(folder, "orders.boxspec.json"), text);
  const { page } = await openCanvas(folder);
  await box(page, STOCK).click({ position: { x: 20, y: 12 } });
  await page.getByRole("button", { name: "Collapse" }).click();
  await status(page, "Collapsed system stock-api.");
  expect(ordersIn(folder)).toBe(text.replace('"y": 80.6 }', '"y": 80.6, "collapsed": true }'));
});

test.each(["conflict", "failed"])("a drag that had already started when saving stopped changes nothing: %s", async (kind) => {
  const folder = tempFolder();
  const diagram = {
    formatVersion: 1,
    name: "Test",
    projects: [{ id: "loja", name: "Loja" }],
    elements: [{ id: "shop", type: "system", name: "shop" }],
    layout: { shop: { x: 500, y: 0 }, loja: { x: 0, y: 0, width: 300, height: 200 } },
  };
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const [shop, loja] = [box(page, "System shop, build"), box(page, "Project Loja, empty")];
  const [name, corner] = [loja.getByText("Loja", { exact: true }), loja.locator(".corner.bottom.right")];
  /** In the drawing, because the notice moves everything on the screen. */
  const placeOf = (what: Locator) => what.getAttribute("style");
  const file = join(folder, "test.boxspec.json");
  let isLost = false;
  await page.route("**/api/**", (route) => (isLost ? route.abort() : route.continue()));

  // Each one is held by a point of it: the heading of the system, the name of the frame, and its corner.
  for (const [what, held] of [[shop, shop], [loja, name], [loja, corner]] as const) {
    await name.click(); // The corners are only there while the frame is selected.
    const place = await placeOf(what);
    const { x, y } = (await held.boundingBox())!;
    await page.mouse.move(x + 8, y + 8);
    await page.mouse.down();
    await page.mouse.move(x + 12, y + 8);
    await page.mouse.move(x + 60, y + 90, { steps: 3 });
    expect(await placeOf(what)).not.toBe(place);
    const putBack = kind === "conflict" ? breakFile(folder, "test.boxspec.json") : undefined;
    isLost = kind === "failed";
    await page.evaluate("dispatchEvent(new Event('focus'))");
    const alert = page.getByRole("alert");
    await alert.getByRole("button", { name: "Reload" }).waitFor();
    const text = readFileSync(file, "utf8");
    const now = JSON.stringify({ ...diagram, objective: `Vender ${x}` }, null, 2);
    await page.mouse.move(x + 70, y + 100);
    await page.mouse.up();

    await expect.poll(() => placeOf(what)).toBe(place);
    expect(await alert.getByRole("listitem").count()).toBe(0);
    isLost = false;
    expect(readFileSync(file, "utf8")).toBe(text);
    putBack?.(now);
    if (kind === "failed") await alert.getByRole("button", { name: "Try again" }).click();
    await alert.waitFor({ state: "detached" });
    expect(readFileSync(file, "utf8")).toBe(putBack ? now : text);
    await expect.poll(() => placeOf(what)).toBe(place);
  }
});
