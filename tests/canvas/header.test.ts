import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { defaultOrdersExport, filesIn, ordersExample, ordersFolder } from "../cli.js";
import { drawingFitted, newPage, openCanvas, serveCanvas } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const ORDERS = "System orders-api, build, project Loja";
const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();
const diagramIn = (folder: string) => JSON.parse(readFileSync(join(folder, "orders.boxspec.json"), "utf8"));

const top = (page: Page, name: string) => page.getByRole("menubar").getByRole("menuitem", { name, exact: true });
const menu = (page: Page, name: string) => page.getByRole("menu", { name, exact: true });
/** With the mouse. */
const choose = async (page: Page, name: string, entry: string) => {
  await top(page, name).click();
  await menu(page, name).getByText(entry, { exact: true }).click();
  await menu(page, name).waitFor({ state: "detached" });
};
/** What the keyboard is at. The keys beside an entry are not part of its name. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const { activeElement: at } = document;
    return at?.getAttribute("aria-label") ?? at?.querySelector(".menu-label")?.textContent ?? at?.textContent;
  });
const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};

test("the page is of Open BoxSpec, and each menu has only what works", async () => {
  const { page } = await openCanvas(ordersFolder());
  await page.getByRole("banner").getByRole("img", { name: "Open BoxSpec" }).waitFor();
  expect(await page.title()).toBe("orders.boxspec.json - Open BoxSpec");

  const menus: Record<string, string[]> = {
    File: ["Diagram details", "Rename the diagram", "Import a project", "Export files", "overview", "integration", "orders-api", "stock-api"],
    Edit: ["Undo", "Redo", "Rename", "Collapse", "Remove", "Link two boxes", "Repeat a style on other boxes"],
    View: ["Shapes panel", "Fields panel", "Open decisions", "Zoom in", "Zoom out", "Real size", "Fit the drawing", "Grid"],
    Settings: ["System", "Light", "Dark", "Grid", "As I left them", "Both open", "Both closed"],
    Help: ["How to begin", "Shortcuts"],
  };
  expect(await page.getByRole("menubar").getByRole("menuitem").allInnerTexts()).toEqual(Object.keys(menus));
  for (const [name, entries] of Object.entries(menus)) {
    await top(page, name).click();
    expect((await menu(page, name).locator(".menu-label").allInnerTexts()).sort()).toEqual([...entries].sort());
    await page.keyboard.press("Escape");
  }
  // Nothing is selected, so there is nothing to rename or remove.
  await top(page, "Edit").click();
  for (const name of ["Rename", "Collapse", "Remove"]) {
    expect(await menu(page, "Edit").getByRole("menuitem", { name, exact: true }).getAttribute("aria-disabled")).toBe("true");
  }
  await menu(page, "Edit").getByRole("menuitem", { name: "Remove" }).click({ force: true });
  await menu(page, "Edit").waitFor();
});

test("the menus work with the keyboard as those of a program", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await top(page, "File").focus();
  await press(page, "ArrowRight", "ArrowRight");
  expect(await focused(page)).toBe("View");
  await press(page, "End", "ArrowRight");
  expect(await focused(page)).toBe("File"); // Round again.
  await press(page, "ArrowDown");
  expect(await focused(page)).toBe("Diagram details");
  await press(page, "ArrowUp");
  expect(await focused(page)).toBe("stock-api");
  await press(page, "ArrowDown", "e"); // A letter goes to what starts with it.
  expect(await focused(page)).toBe("Export files");
  await press(page, "ArrowRight");
  await menu(page, "Edit").waitFor();
  expect(await focused(page)).toBe("Undo");
  await press(page, "Escape");
  await menu(page, "Edit").waitFor({ state: "detached" });
  expect(await focused(page)).toBe("Edit");
  await press(page, "ArrowUp");
  expect(await focused(page)).toBe("Repeat a style on other boxes");
  await press(page, "Tab"); // Closes, and goes on.
  await menu(page, "Edit").waitFor({ state: "detached" });
  expect(await page.evaluate(() => document.activeElement?.closest("[role=menubar]"))).toBeNull();

  // Space changes what is on or off and stays, Enter chooses and closes.
  await top(page, "View").focus();
  await press(page, "Enter", "Space");
  await expect.poll(() => page.getByRole("region", { name: "Shapes", exact: true }).count()).toBe(0);
  await menu(page, "View").waitFor();
  await press(page, "Enter");
  await page.getByRole("region", { name: "Shapes", exact: true }).waitFor();
  await menu(page, "View").waitFor({ state: "detached" });
  expect(await focused(page)).toBe("View");
  // One stop for Tab.
  await press(page, "Shift+Tab", "Tab");
  expect(await focused(page)).toBe("View");
  expect(filesIn(folder)).toEqual({ "orders.boxspec.json": readFileSync(join(ordersExample, "orders.boxspec.json"), "utf8") });
});

test("the menus open one after the other with the mouse, and close with a click outside", async () => {
  const { page } = await openCanvas(ordersFolder());
  await top(page, "File").click();
  await menu(page, "File").waitFor();
  await top(page, "Help").hover();
  await menu(page, "Help").waitFor();
  expect(await page.getByRole("menu").count()).toBe(1);
  await top(page, "Help").click();
  await menu(page, "Help").waitFor({ state: "detached" });
  await top(page, "Edit").hover();
  expect(await page.getByRole("menu").count()).toBe(0);
  await top(page, "Edit").click();
  await page.locator(".react-flow__pane").click({ position: { x: 640, y: 40 } });
  await menu(page, "Edit").waitFor({ state: "detached" });
});

test("a finger can choose from a menu, and it fits in a narrow window", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage({ hasTouch: true, viewport: { width: 640, height: 700 }, colorScheme: "light" });
  await page.goto(url);
  await drawingFitted(page);
  await top(page, "Settings").tap();
  await menu(page, "Settings").getByRole("menuitemradio", { name: "Dark" }).tap();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  await page.setViewportSize({ width: 420, height: 420 });
  for (const name of ["File", "Help"]) {
    await top(page, name).tap();
    const { x, y, width, height } = (await menu(page, name).boundingBox())!;
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(420);
    expect(y + height).toBeLessThanOrEqual(420);
    await top(page, name).tap();
  }
});

test("the menus do the same as the buttons and the keys", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await choose(page, "File", "overview");
  await status(page, "Copied overview.");
  const exported = defaultOrdersExport();
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe(exported["overview.md"]);
  await choose(page, "File", "Export files");
  await page.getByRole("region", { name: "Export" }).getByRole("heading").waitFor();
  expect(filesIn(join(folder, "export"))).toEqual(exported);
  await page.getByRole("button", { name: "Close export result" }).click();

  await box(page, ORDERS).focus();
  await choose(page, "Edit", "Rename");
  await page.getByRole("textbox", { name: "New name" }).fill("sales-api");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).elements[0].name).toBe("sales-api");
  await choose(page, "Edit", "Undo");
  await expect.poll(() => diagramIn(folder).elements[0].name).toBe("orders-api");
  await choose(page, "Edit", "Collapse");
  await expect.poll(() => diagramIn(folder).layout["orders-api"].collapsed).toBe(true);
  await choose(page, "Edit", "Expand");
  await choose(page, "Edit", "Remove");
  await expect.poll(() => diagramIn(folder).elements.length).toBe(1);
  await choose(page, "Edit", "Undo");
  await expect.poll(() => diagramIn(folder).elements.length).toBe(2);

  await choose(page, "Edit", "Link two boxes");
  await page.getByText("Choose the box where the relation starts").waitFor();
  await choose(page, "Edit", "Link two boxes");
  await page.getByText("Choose the box where the relation starts").waitFor({ state: "detached" });

  await choose(page, "View", "Open decisions");
  await page.getByRole("list", { name: "Open decisions" }).waitFor();
  await choose(page, "View", "Real size");
  await page.getByRole("button", { name: "Zoom 100%. Go to 100%" }).waitFor();
  await choose(page, "View", "Zoom in");
  await page.getByRole("button", { name: "Zoom 120%. Go to 100%" }).waitFor();
});

test("the help says how to begin and what the keys do, and gives the keyboard back", async () => {
  const { page } = await openCanvas(ordersFolder());
  for (const name of ["How to begin", "Shortcuts"]) {
    await top(page, "Help").focus();
    await press(page, "ArrowDown");
    if (name === "Shortcuts") await press(page, "ArrowDown");
    await press(page, "Enter");
    const dialog = page.getByRole("dialog", { name });
    await dialog.waitFor();
    await press(page, "Escape");
    await dialog.waitFor({ state: "detached" });
    expect(await focused(page)).toBe("Help");
  }
});

test("the diagram is renamed in the header, which says if everything is in the file", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const header = page.getByRole("banner");
  await header.getByText("Saved", { exact: true }).waitFor();
  const name = header.getByRole("textbox", { name: "Diagram name" });

  await header.getByRole("button", { name: "Orders and stock" }).click();
  expect(await name.inputValue()).toBe("Orders and stock");
  await page.keyboard.type("Loja"); // It is all selected.
  await header.getByText("Not saved yet").waitFor();
  expect(diagramIn(folder).name).toBe("Orders and stock");
  // It is being typed here, so the fields do not say that it was left behind.
  expect(await page.getByText("Typed and not saved:").count()).toBe(0);
  await press(page, "Enter");
  await page.getByRole("heading", { name: "Loja", exact: true }).first().waitFor();
  await expect.poll(() => diagramIn(folder).name).toBe("Loja");
  await header.getByText("Saved", { exact: true }).waitFor();
  expect(await focused(page)).toBe("Loja");

  await press(page, "Enter");
  await page.keyboard.type("Other");
  await press(page, "Escape");
  await header.getByRole("button", { name: "Loja" }).waitFor();
  expect(diagramIn(folder).name).toBe("Loja");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await header.getByRole("button", { name: "Orders and stock" }).waitFor();
});

test("a name that the diagram does not accept stays with its reason, there and in the fields", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await box(page, ORDERS).focus();
  await choose(page, "File", "Rename the diagram");
  const name = page.getByRole("textbox", { name: "Diagram name" });
  await name.fill("  ");
  await press(page, "Enter");
  await expect.poll(() => name.getAttribute("aria-invalid")).toBe("true");
  await page.getByRole("banner").getByRole("alert").getByText("This is empty.").waitFor();
  await page.getByRole("button", { name: "Discard diagram name" }).click();
  expect(await name.inputValue()).toBe("Orders and stock");
  expect(await focused(page)).toBe("Diagram name");

  await name.fill(" ");
  await box(page, ORDERS).focus();
  await page.getByRole("button", { name: "Orders and stock" }).waitFor();
  await page.getByRole("button", { name: "name of the diagram" }).click();
  await expect.poll(() => focused(page)).toBe("Name");
  await page.getByRole("complementary").getByRole("button", { name: "Discard Name" }).click();
  expect(diagramIn(folder).name).toBe("Orders and stock");
});

test("a name typed in the header is not lost when the file changes outside", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await choose(page, "File", "Rename the diagram");
  await page.getByRole("textbox", { name: "Diagram name" }).fill("Loja");
  const path = join(folder, "orders.boxspec.json");
  writeFileSync(path, readFileSync(path, "utf8").replace("FastAPI", "Flask"));
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("banner").getByText("Not saving", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("alert", { name: "This change is not in the file." }).getByText("Loja").waitFor();
  expect(diagramIn(folder).name).toBe("Orders and stock");
});

test("a click on the reason keeps the name in the header, and the ring of its button can be seen", async () => {
  const { page } = await openCanvas(ordersFolder());
  await choose(page, "File", "Rename the diagram");
  const name = page.getByRole("textbox", { name: "Diagram name" });
  await name.fill(" ");
  await press(page, "Enter");
  await page.getByRole("banner").getByText("This is empty.").click();
  expect(await focused(page)).toBe("Diagram name");
  await press(page, "Tab");
  expect(await focused(page)).toBe("Discard diagram name");
  const [ring, ground] = await page.evaluate(() => {
    const at = document.activeElement!;
    return [getComputedStyle(at).outlineColor, getComputedStyle(at.closest(".card")!).backgroundColor];
  });
  expect([ring, ground]).toEqual(["rgb(23, 102, 76)", "rgb(255, 255, 255)"]);
});

test("a name cannot be typed in the header when nothing can be saved", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await choose(page, "File", "Rename the diagram");
  const path = join(folder, "orders.boxspec.json");
  writeFileSync(path, readFileSync(path, "utf8").replace("FastAPI", "Flask"));
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("banner").getByText("Not saving", { exact: true }).waitFor();
  expect(await page.getByRole("textbox", { name: "Diagram name" }).isEditable()).toBe(false);
});

test("an open menu closes when a key goes to another one", async () => {
  const { page } = await openCanvas(ordersFolder());
  for (const [key, name] of [["End", "Help"], ["v", "View"], ["Home", "File"]] as const) {
    await top(page, "Edit").click();
    await menu(page, "Edit").waitFor();
    await press(page, key);
    expect(await focused(page)).toBe(name);
    expect(await page.getByRole("menu").count()).toBe(0);
  }
});

test("Escape closes the result of an export that a menu started", async () => {
  const { page } = await openCanvas(ordersFolder());
  await choose(page, "File", "Export files");
  const result = page.getByRole("region", { name: "Export" });
  await result.getByRole("heading").waitFor();
  await press(page, "Escape");
  await result.waitFor({ state: "detached" });
});

test("the diagram is in the middle of the header, in the line of the menus, with the name of its file", async () => {
  const { url } = await serveCanvas(ordersFolder());
  const page = await newPage({ viewport: { width: 1440, height: 800 } });
  await page.goto(url);
  await drawingFitted(page);
  const bar = page.getByRole("banner");
  const diagram = bar.getByRole("group", { name: "Diagram", exact: true });
  await diagram.getByRole("button", { name: "Orders and stock" }).waitFor();
  await diagram.getByText("orders.boxspec.json", { exact: true }).waitFor();
  await diagram.getByRole("combobox", { name: "Diagram kind" }).waitFor();
  const middleOf = async (one: ReturnType<Page["locator"]>) => {
    const { x, y, width, height } = (await one.boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };
  const [middle, menus] = [await middleOf(diagram), await middleOf(bar.getByRole("menubar"))];
  expect(Math.abs(middle.x - 720)).toBeLessThan(2);
  expect(Math.abs(middle.y - menus.y)).toBeLessThan(3);

  // Nothing of the header is over another part, however wide the window is and however long the name.
  await diagram.getByRole("button", { name: "Orders and stock" }).click();
  await page.keyboard.type("Orders and stock of every shop ".repeat(5).trim());
  await page.keyboard.press("Enter");
  await diagram.getByRole("button", { name: /^Orders and stock of every shop/ }).waitFor();
  for (const width of [1440, 1240, 1140, 1139, 1000, 820, 640, 420]) {
    await page.setViewportSize({ width, height: 800 });
    const boxes = await Promise.all(
      [bar.getByRole("menubar"), diagram, page.locator(".brand-actions")].map(async (one) => (await one.boundingBox())!),
    );
    for (const [index, a] of boxes.entries()) {
      expect(a.x + a.width, `${width}`).toBeLessThanOrEqual(width);
      for (const b of boxes.slice(index + 1)) {
        const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
        expect(isApart, `${width}: ${JSON.stringify([a, b])}`).toBe(true);
      }
    }
  }
});
