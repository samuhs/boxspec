/// <reference lib="dom" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { drawingFitted, newPage, openCanvas } from "./canvas.js";

const box = (page: Page, name: string | RegExp) => page.getByRole("group", { name, exact: true });
const palette = (page: Page) => page.getByRole("region", { name: "Shapes" });
const shape = (page: Page, name: string) => palette(page).getByRole("button", { name, exact: true });
const newName = (page: Page) => page.getByRole("textbox", { name: "New name" });
const line = (page: Page, about: string | RegExp = /^Quick text/) => page.getByRole("textbox", { name: about });
const fieldsOf = (page: Page, what: string) => page.getByRole("complementary", { name: `Fields of ${what}`, exact: true });
const fileIn = (folder: string) => join(folder, "test.boxspec.json");
const textIn = (folder: string) => readFileSync(fileIn(folder), "utf8");
const diagramIn = (folder: string) => JSON.parse(textIn(folder));
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

const items = [
  { id: "create", type: "endpoint", name: "POST /orders" },
  { id: "db", type: "database", name: "orders-db" },
];
const shop = { id: "shop", type: "system", name: "shop", items };
const stock = { id: "stock", type: "system", name: "stock" };
const rates = { id: "rates", type: "database", name: "rates" };
const note = { id: "note", shape: "rectangle", text: "lembrar" };
const loja = { id: "loja", name: "Loja" };
const SHOP = "System shop, build";
const RATES = "Shared database rates, build";
const NOTE = "Rectangle lembrar";

/** Boxes without a project: a system at the left, and three more in a column beside it. */
const plain = {
  formatVersion: 1,
  name: "Test",
  elements: [shop, stock, rates],
  shapes: [note],
  layout: { shop: { x: 0, y: 0 }, stock: { x: 500, y: 0 }, rates: { x: 500, y: 200 }, note: { x: 500, y: 400 } },
};

async function openProject(diagram: object = plain) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page, url, stop } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page, url, stop };
}

/** The project of each box of the file that is in one, by the ids. */
function membersIn(folder: string): Record<string, string> {
  const { elements, shapes = [] } = diagramIn(folder);
  const boxes: { id: string; project?: string }[] = [...elements, ...shapes];
  return Object.fromEntries(boxes.flatMap(({ id, project }) => (project === undefined ? [] : [[id, project]])));
}

/** Goes to a box with the keyboard, and types a line for it. */
async function typeFor(page: Page, name: string | RegExp, text: string) {
  await box(page, name).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

test("with the keyboard only, a project is created, takes boxes and gets new ones", async () => {
  const { folder, page } = await openProject();
  await typeFor(page, SHOP, "project: Loja");
  await expect.poll(() => diagramIn(folder)).toMatchObject({ projects: [loja], elements: [{ ...shop, project: "loja" }, stock, rates] });
  await typeFor(page, NOTE, "project: loja"); // The same one, whatever the case.
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", note: "loja" });

  // Without anything selected, it creates one, ready for what is in it.
  await line(page).press("Escape");
  await line(page).press("Escape");
  await line(page, "Quick text for the drawing").waitFor();
  await page.keyboard.type("project: Estoque");
  await page.getByText("Add project Estoque", { exact: true }).waitFor();
  await page.keyboard.press("Enter");
  await line(page, "Quick text for project Estoque").waitFor();
  await page.keyboard.type("queue events: RabbitMQ");
  await page.getByText("Add shared queue events to project Estoque, with technology RabbitMQ", { exact: true }).waitFor();
  await page.keyboard.press("Enter");
  // From a box, Escape goes to its project, to type another one.
  await line(page, "Quick text for queue events").press("Escape");
  await line(page, "Quick text for project Estoque").waitFor();
  await page.keyboard.type("stock-sync: Go");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => diagramIn(folder).elements.slice(3))
    .toEqual([
      { id: "events", type: "queue", name: "events", technology: "RabbitMQ", project: "estoque" },
      { id: "stock-sync", type: "system", name: "stock-sync", stack: "Go", project: "estoque" },
    ]);
  expect(diagramIn(folder).projects).toEqual([loja, { id: "estoque", name: "Estoque" }]);
});

test("after one new box the line is for it, and after several, or a project for a box, it is for what it was", async () => {
  const { folder, page } = await openProject();
  // The id of a new project is not the one of a box with the same name.
  await typeFor(page, SHOP, "project: rates");
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "rates-2" });
  await line(page, "Quick text for system shop").waitFor();

  await line(page).fill("PATCH /orders\nPUT /orders");
  await line(page).press("Enter");
  await box(page, /^Endpoint PUT \/orders of shop/).waitFor();
  await line(page, "Quick text for system shop").waitFor();

  // The one with a problem waits there for the same box.
  await line(page).fill("tool find\ndelete /orders");
  await line(page).press("Enter");
  await box(page, /^Tool find of shop/).waitFor();
  expect(await line(page, "Quick text for system shop").inputValue()).toBe("delete /orders");

  await line(page).fill("tool list");
  await line(page).press("Enter");
  await line(page, "Quick text for tool list").waitFor();
});

/** Two projects side by side, with a frame that the author sized, a queue between them and a box of nobody. */
const framed = {
  ...plain,
  projects: [loja, { id: "estoque", name: "Estoque" }],
  elements: [{ ...shop, project: "loja" }, { ...stock, project: "estoque" }, rates],
  layout: {
    loja: { x: -40, y: -60, width: 460, height: 460 },
    estoque: { x: 460, y: -60, width: 400, height: 220 },
    ...plain.layout,
  },
};
const IN_LOJA = "System shop, build, project Loja";
const LOJA = /^Project Loja, /;

const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();
const boundsOf = async (page: Page, name: string | RegExp) => (await box(page, name).boundingBox())!;
const zoomOf = (page: Page): Promise<number> =>
  page.evaluate(`new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")).transform).a`);

/** Holds a box by its heading, or a frame by its name, and moves it, in units of the drawing. */
async function carry(page: Page, name: string | RegExp, right: number, down: number) {
  const { x, y } = await boundsOf(page, name);
  const zoom = await zoomOf(page);
  const hold = { x: x + 22 * zoom, y: y + 14 * zoom };
  await page.mouse.move(hold.x, hold.y);
  await page.mouse.down();
  await page.mouse.move(hold.x + 2, hold.y); // The box leaves from where the drag is noticed.
  await page.mouse.move(hold.x + 2 + right * zoom, hold.y + down * zoom, { steps: 5 });
}

async function drag(page: Page, name: string | RegExp, right: number, down: number) {
  await carry(page, name, right, down);
  await page.mouse.up();
}

/** Where a place of the drawing is on the screen, from a box that is at 0, 0. */
async function onScreen(page: Page, origin: string | RegExp, x: number, y: number) {
  const [{ x: left, y: top }, zoom] = [await boundsOf(page, origin), await zoomOf(page)];
  return { x: left + x * zoom, y: top + y * zoom };
}

async function dropShape(page: Page, name: string, to: { x: number; y: number }) {
  await shape(page, name).scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await shape(page, name).boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

/** Drags the last corner of a frame, which is there while it is selected. */
async function resize(page: Page, name: RegExp, right: number, down: number) {
  await box(page, name).locator(".project-name").click();
  const zoom = await zoomOf(page);
  const { x, y, width, height } = (await box(page, name).locator(".corner.bottom.right").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + right * zoom, y + height / 2 + down * zoom, { steps: 5 });
  await page.mouse.up();
}

test("a box left in a frame is in its project, and leaving it outside takes it out", async () => {
  const { folder, page } = await openProject(framed);
  const before = textIn(folder);
  expect(await box(page, RATES).innerText()).not.toMatch(/project|Loja/);

  // What would happen shows while the box is still in the hand.
  await carry(page, RATES, -420, 0);
  await box(page, `${RATES}, project Loja`).getByText("Loja", { exact: true }).waitFor();
  await expect.poll(() => node(page, "loja").getAttribute("class")).toContain("drop-target");
  expect(textIn(folder)).toBe(before);
  await page.mouse.up();
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque", rates: "loja" });
  await status(page, /Put database rates in project Loja\./);

  await drag(page, `${RATES}, project Loja`, 420, 60);
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque" });
  await box(page, RATES).waitFor();

  // Each one is a step to undo, with the place and the project together.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque", rates: "loja" });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => textIn(folder)).toBe(before);
});

test("from one frame to the other, a box changes project, and it is the middle of the box that counts", async () => {
  const { folder, page } = await openProject(framed);
  const { width } = await boundsOf(page, RATES);
  const half = width / (await zoomOf(page)) / 2;
  // The frame ends at 420. The box is at 500, 200.
  await drag(page, RATES, 420 - 500 - half - 12, 0);
  await status(page, /^Moved database rates/);
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque", rates: "loja" });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque" });
  await drag(page, RATES, 420 - 500 - half + 12, 0);
  await status(page, /^Moved database rates/);
  expect(membersIn(folder)).toEqual({ shop: "loja", stock: "estoque" });

  await drag(page, "System stock, build, project Estoque", -480, 260);
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "loja" });
  await box(page, "Project Estoque, empty").waitFor();
});

test("a project dropped from the shapes takes the boxes under it that have none, and is named at once", async () => {
  const { folder, page } = await openProject({ ...plain, projects: [loja], elements: [shop, { ...stock, project: "loja" }, rates] });
  const before = textIn(folder);
  await dropShape(page, "Project", await onScreen(page, SHOP, 620, 200));
  await newName(page).waitFor();
  await page.keyboard.type("Estoque & <b>preços</b>");
  await page.keyboard.press("Enter");
  // The middle of "note" is out of the new frame, and "stock" is of another project.
  await expect.poll(() => membersIn(folder)).toEqual({ stock: "loja", rates: "project" });
  await box(page, "Project Estoque & <b>preços</b>, 1 box").waitFor();
  await box(page, `${RATES}, project Estoque & <b>preços</b>`).waitFor();
  await page.getByRole("button", { name: "Undo" }).click(); // The name.
  await page.getByRole("button", { name: "Undo" }).click(); // The frame, with what it took.
  await expect.poll(() => textIn(folder)).toBe(before);
});

test("one that is dropped on another frame is refused with the reason", async () => {
  const { folder, page } = await openProject(framed);
  const before = textIn(folder);
  await dropShape(page, "Project", await onScreen(page, IN_LOJA, 100, 350));
  await page.getByText("A project does not go inside another one. Drop it outside.").waitFor();
  expect(textIn(folder)).toBe(before);
});

test("what is created in a frame is in its project", async () => {
  const { folder, page } = await openProject(framed);
  await dropShape(page, "Queue", await onScreen(page, IN_LOJA, 150, 340));
  await newName(page).press("Enter");
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque", queue: "loja" });

  // With a click, inside the frame that is selected, in a free place.
  await box(page, "Project Estoque, 1 box").locator(".project-name").click();
  await shape(page, "Circle").click();
  await page.keyboard.type("avisa");
  await page.keyboard.press("Enter");
  await expect.poll(() => membersIn(folder)).toMatchObject({ text: "estoque" });
  const [frame, circle] = [await boundsOf(page, /^Project Estoque/), await boundsOf(page, /^Circle avisa/)];
  expect(circle.x).toBeGreaterThan(frame.x);
  expect(circle.x + circle.width).toBeLessThan(frame.x + frame.width);
  expect(circle.y + circle.height).toBeLessThan(frame.y + frame.height);

  // A part of a system has no place in the frame itself.
  await box(page, LOJA).locator(".project-name").click();
  const before = textIn(folder);
  await shape(page, "Endpoint").click();
  await palette(page).getByText(/system/i).last().waitFor();
  expect(textIn(folder)).toBe(before);
});

test("a step from a box is in the project of the box, with a click and with a line", async () => {
  const { folder, page } = await openProject(framed);
  await box(page, "Endpoint POST /orders of shop, build").click();
  await shape(page, "Rectangle").click();
  await page.keyboard.type("valida");
  await page.keyboard.press("Enter");
  await box(page, "Rectangle valida, project Loja").waitFor();
  await typeFor(page, "Rectangle valida, project Loja", "step grava");
  await box(page, "Rectangle grava, project Loja").waitFor();
  const frame = await boundsOf(page, LOJA);
  for (const name of ["valida", "grava"]) {
    const { x, y, width, height } = await boundsOf(page, `Rectangle ${name}, project Loja`);
    expect([x > frame.x, y > frame.y, x + width < frame.x + frame.width, y + height < frame.y + frame.height]).toEqual([true, true, true, true]);
  }
  expect(membersIn(folder)).toMatchObject({ stock: "estoque", shop: "loja" });
});

test("moving a frame takes what is in its project along, and nothing else", async () => {
  const { folder, page } = await openProject({
    ...framed,
    shapes: [{ ...note, project: "loja" }, { id: "free", shape: "circle", text: "livre" }],
    layout: { ...framed.layout, note: { x: 200, y: 300 }, free: { x: 20, y: 300 } },
  });
  const before = textIn(folder);
  const old = diagramIn(folder).layout;
  // Over the boxes of nobody and of the other project.
  await drag(page, LOJA, 300, 40);
  await status(page, /^Moved project Loja/);
  const { layout } = diagramIn(folder);
  const [right, down] = [layout.loja.x - old.loja.x, layout.loja.y - old.loja.y];
  expect(Math.abs(right - 300)).toBeLessThan(4);
  expect(layout).toEqual({
    ...old,
    loja: { ...old.loja, x: old.loja.x + right, y: old.loja.y + down },
    shop: { x: right, y: down },
    note: { x: 200 + right, y: 300 + down },
  });
  expect(membersIn(folder)).toEqual({ shop: "loja", note: "loja", stock: "estoque" });
  // What is over a frame without being of its project says so.
  await box(page, "System stock, build, project Estoque").getByText("Estoque", { exact: true }).waitFor();
  await box(page, "Shared database rates, build, in no project").getByText("no project").waitFor();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => textIn(folder)).toBe(before);
});

test("resizing a frame takes the free boxes that it covers, and leaves those out of it in the drawing", async () => {
  const { folder, page } = await openProject(framed);
  const before = textIn(folder);
  await resize(page, LOJA, 330, 200);
  // Over "stock", which is of the other project and stays there.
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque", rates: "loja", note: "loja" });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => textIn(folder)).toBe(before);

  await resize(page, LOJA, -280, -330);
  await expect.poll(() => membersIn(folder)).toEqual({ stock: "estoque" });
  const { elements, layout } = diagramIn(folder);
  expect(elements).toHaveLength(3);
  expect(layout).toMatchObject(plain.layout);
  expect(layout.loja.width).toBeLessThan(200);
  await box(page, SHOP).waitFor();
});

test("removing a project keeps its boxes, and the page says so", async () => {
  const { folder, page } = await openProject(framed);
  const before = textIn(folder);
  await box(page, LOJA).locator(".project-name").click();
  await page.keyboard.press("Delete");
  await status(page, "Removed project Loja. The box that was in it stays, in no project.");
  const { projects, elements, layout } = diagramIn(folder);
  expect(projects).toEqual([{ id: "estoque", name: "Estoque" }]);
  expect(elements).toEqual([shop, { ...stock, project: "estoque" }, rates]);
  expect(layout).toEqual({ estoque: framed.layout.estoque, ...plain.layout });
  await page.getByRole("button", { name: "Undo removal" }).click();
  await expect.poll(() => textIn(folder)).toBe(before);
});

test("the inside of a frame is of the drawing, and only its border and its name are of the frame", async () => {
  const { folder, page } = await openProject(framed);
  const before = textIn(folder);
  const inside = await onScreen(page, IN_LOJA, 150, 340);
  await box(page, IN_LOJA).click({ position: { x: 20, y: 12 } });
  await fieldsOf(page, "system shop").waitFor();
  await page.mouse.click(inside.x, inside.y);
  await fieldsOf(page, "the diagram").waitFor();

  // The view moves with a drag from there, and what is in the frame can be selected.
  const { x } = await boundsOf(page, LOJA);
  await page.mouse.move(inside.x, inside.y);
  await page.mouse.down();
  await page.mouse.move(inside.x + 50, inside.y + 20, { steps: 5 });
  await page.mouse.up();
  expect(Math.round((await boundsOf(page, LOJA)).x - x)).toBe(50);
  expect(textIn(folder)).toBe(before);
  await box(page, "Endpoint POST /orders of shop, build").click();
  await fieldsOf(page, "endpoint POST /orders").waitFor();

  const frame = await boundsOf(page, LOJA);
  await page.mouse.click(frame.x + frame.width, frame.y + frame.height / 2);
  await fieldsOf(page, "project Loja").waitFor();
});

test("a frame is not an end of an arrow, and one can go over its border", async () => {
  const { folder, page } = await openProject(framed);
  await box(page, IN_LOJA).click({ position: { x: 20, y: 12 } });
  await page.getByRole("button", { name: "Link two boxes" }).click();
  await box(page, IN_LOJA).click({ position: { x: 20, y: 12 } });
  await box(page, "Project Estoque, 1 box").locator(".project-name").click();
  expect(diagramIn(folder).relations).toBeUndefined();
  await box(page, "System stock, build, project Estoque").click({ position: { x: 20, y: 12 } });
  await expect.poll(() => diagramIn(folder).relations).toMatchObject([{ from: "shop", to: "stock" }]);
  await box(page, "Relation from shop to stock").waitFor();
});

test("the panel renames a project and says in which one a box is", async () => {
  const twins = [loja, { id: "loja-2", name: "Loja" }];
  const { folder, page } = await openProject({ ...plain, projects: twins });
  await box(page, NOTE).focus();
  const choice = fieldsOf(page, "shape lembrar").getByLabel("Project", { exact: true });
  expect(await choice.locator("option").allInnerTexts()).toEqual(["none", "Loja (id loja)", "Loja (id loja-2)"]);
  await box(page, "Project Loja (id loja), empty").waitFor();
  await choice.selectOption({ label: "Loja (id loja-2)" });
  await expect.poll(() => membersIn(folder)).toEqual({ note: "loja-2" });
  // It is in the frame now, as if it had been dropped there.
  const [frame, inside] = [await boundsOf(page, /^Project Loja .*, 1 box/), await boundsOf(page, `${NOTE}, project Loja (id loja-2)`)];
  expect(inside.x).toBeGreaterThan(frame.x);
  expect(inside.y + inside.height).toBeLessThan(frame.y + frame.height);

  const { layout } = diagramIn(folder);
  expect(layout["loja-2"]).toMatchObject({ width: 520, height: 320 });
  expect([layout.note.x - layout["loja-2"].x, layout.note.y - layout["loja-2"].y]).toEqual([24, 52]);
  // Two with the same name are told apart on each box too.
  await box(page, `${NOTE}, project Loja (id loja-2)`).getByText("Loja (id loja-2)", { exact: true }).waitFor();

  await box(page, "Project Loja (id loja-2), 1 box").focus();
  await page.keyboard.press("F2");
  await newName(page).fill("Checkout");
  await page.keyboard.press("Enter");
  await box(page, `${NOTE}, project Checkout`).waitFor();
  await box(page, `${NOTE}, project Checkout`).focus();
  await choice.selectOption({ label: "none" });
  await expect.poll(() => membersIn(folder)).toEqual({});
  await box(page, "Project Checkout, empty").waitFor();
  // A part of a system has no such field.
  await box(page, "Endpoint POST /orders of shop, build").focus();
  await fieldsOf(page, "endpoint POST /orders").waitFor();
  expect(await page.getByLabel("Project", { exact: true }).count()).toBe(0);
});

test("a project created from a box goes around it, and one without a box is empty and out of the others", async () => {
  const { folder, page } = await openProject();
  await box(page, "Endpoint POST /orders of shop, build").click();
  await shape(page, "Project").click();
  await page.keyboard.type("Loja");
  await page.keyboard.press("Enter");
  await box(page, "Project Loja, 1 box").waitFor();
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "project" });

  await line(page).press("Escape");
  await line(page, "Quick text for the drawing").waitFor();
  await shape(page, "Project").click();
  await page.keyboard.type("Vazio");
  await page.keyboard.press("Enter");
  await box(page, "Project Vazio, empty").waitFor();
  expect(membersIn(folder)).toEqual({ shop: "project" });
  const empty = await boundsOf(page, "Project Vazio, empty");
  for (const name of [`${SHOP}, project Loja`, "System stock, build", RATES, NOTE]) {
    const { y, height } = await boundsOf(page, name);
    expect(y + height).toBeLessThan(empty.y);
  }
});

test("projects without a place are drawn apart, each one around its own boxes, and opening changes nothing", async () => {
  const members = ["loja", "estoque", undefined].flatMap((project, column) =>
    [0, 1].map((row) => ({ id: `s${column}${row}`, type: "system", name: `s${column}${row}`, project })),
  );
  const { folder, page } = await openProject({
    ...framed,
    elements: members,
    relations: [{ id: "r", from: "s00", to: "s10" }, { id: "q", from: "s11", to: "s01" }],
    shapes: [{ ...note, project: "estoque" }],
    flows: [{ id: "f", from: "s00", to: "note" }],
    layout: undefined,
  });
  const before = textIn(folder);
  const frames = { loja: await boundsOf(page, /^Project Loja/), estoque: await boundsOf(page, /^Project Estoque/) };
  const isIn = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(isIn(frames.loja, frames.estoque)).toBe(false);
  for (const [id, project] of [...members.map((member) => [member.id, member.project]), ["note", "estoque"]] as const) {
    const bounds = (await node(page, id!).boundingBox())!;
    expect([id, isIn(bounds, frames.loja), isIn(bounds, frames.estoque)]).toEqual([id, project === "loja", project === "estoque"]);
  }
  await page.reload();
  await drawingFitted(page);
  expect(textIn(folder)).toBe(before);
});

test("a frame grows for what is of its project, wherever the file says that it is", async () => {
  const { folder, page } = await openProject({
    ...framed,
    elements: [...framed.elements.slice(0, 2), { ...rates, project: "loja" }],
    layout: { ...framed.layout, rates: { x: 0, y: 600 } },
  });
  const before = textIn(folder);
  const [frame, far] = [await boundsOf(page, LOJA), await boundsOf(page, `${RATES}, project Loja`)];
  expect(far.y + far.height).toBeLessThan(frame.y + frame.height);
  expect(far.x).toBeGreaterThan(frame.x);
  expect(textIn(folder)).toBe(before);
});

test("a system that grows or is collapsed stays in its project, and its frame goes on around it", async () => {
  const { folder, page } = await openProject({ ...framed, layout: { ...framed.layout, loja: { x: -40, y: -60, width: 340, height: 260 } } });
  const isAround = async (name: string) => {
    const [frame, inside] = [await boundsOf(page, LOJA), await boundsOf(page, name)];
    return inside.y + inside.height < frame.y + frame.height;
  };
  await typeFor(page, IN_LOJA, "GET /a");
  for (const route of ["b", "c", "d", "e"]) {
    await line(page).press("Escape");
    await line(page, "Quick text for system shop").waitFor();
    await page.keyboard.type(`GET /${route}`);
    await page.keyboard.press("Enter");
    await box(page, `Endpoint GET /${route} of shop, build`).waitFor();
  }
  expect(await isAround(IN_LOJA)).toBe(true);
  await box(page, IN_LOJA).focus();
  await page.keyboard.press("Space");
  await box(page, "System shop, build, collapsed, project Loja").waitFor();
  expect(membersIn(folder)).toEqual({ shop: "loja", stock: "estoque" });
  expect(diagramIn(folder).layout.loja).toEqual({ x: -40, y: -60, width: 340, height: 260 });
});

test("where two frames are one over the other, a box stays in its own, and a new one goes to the smaller", async () => {
  const over = { x: 100, y: -60, width: 760, height: 460 };
  const { folder, page } = await openProject({ ...framed, layout: { ...framed.layout, estoque: over } });
  await drag(page, IN_LOJA, 150, 20);
  await status(page, /^Moved system shop/);
  expect(membersIn(folder)).toEqual({ shop: "loja", stock: "estoque" });
  // Over both, and "loja" is the smaller one.
  await drag(page, "System stock, build, project Estoque", -300, 200);
  await status(page, /^Moved system stock/);
  expect(membersIn(folder)).toEqual({ shop: "loja", stock: "estoque" });
  // The file has it over the last frame, but in no project.
  await drag(page, `${RATES}, in no project`, -280, 100);
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "loja", stock: "estoque", rates: "loja" });
});

test("a line about projects that cannot be applied says why", async () => {
  const { page } = await openProject({ ...framed, projects: [...framed.projects, { id: "loja-2", name: "Loja" }] });
  const refused = async (name: string | RegExp, text: string, reason: string) => {
    await box(page, name).focus();
    await page.keyboard.press("Enter");
    await line(page).fill(text);
    await page.getByText(reason, { exact: true }).waitFor();
  };
  await refused("Endpoint POST /orders of shop, build", "project: Estoque", "POST /orders is in the project of its system. Select the system to change it.");
  await refused(RATES, "project: Loja", "2 projects are named Loja. Write the id of one of them: loja, loja-2.");
  await line(page).fill("project: loja-2");
  await page.getByText("Put rates in project Loja (id loja-2)", { exact: true }).waitFor();
});

test("many projects with long names are all there", async () => {
  const long = "Plataforma de vendas pela web com o checkout novo e a integração com o ERP das lojas físicas";
  const many = Array.from({ length: 30 }, (_, index) => ({ id: `p${index}`, name: index % 2 ? long : "Loja" }));
  const elements = many.map(({ id }) => ({ id: `s-${id}`, type: "system", name: `s-${id}`, project: id }));
  const { page } = await openProject({ ...framed, projects: many, elements, layout: undefined, shapes: [] });
  expect(await page.locator(".react-flow__node-project").count()).toBe(30);
  const shown = `${long} (id p1)`; // Half of them have this name.
  const tag = box(page, `System s-p1, build, project ${shown}`).getByText(shown);
  const system = await boundsOf(page, `System s-p1, build, project ${shown}`);
  expect((await tag.boundingBox())!.width).toBeLessThanOrEqual(system.width + 1);
  expect(await tag.getAttribute("title")).toBe(`Project ${shown}`);
});

test("the names of the projects can be read in light and dark, in the frame and in each box", async () => {
  const { url } = await openProject({ ...framed, layout: { ...framed.layout, rates: { x: 0, y: 260 } } });
  for (const colorScheme of ["light", "dark"] as const) {
    const page = await newPage({ colorScheme });
    await page.goto(url);
    await drawingFitted(page);
    const ratios = await page.evaluate(`(() => {
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const light = (color) => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((part) => {
          const value = part / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const back = getComputedStyle(document.querySelector(".react-flow")).backgroundColor;
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      const name = style(".project-name");
      return {
        back,
        name: ratio(name.color, name.backgroundColor),
        tag: ratio(style(".project-tag:not(.outside)").color, back),
        outside: ratio(style(".project-tag.outside").color, back),
        border: ratio(style(".project-border .border").stroke, back),
      };
    })()`) as Record<string, number | string>;
    expect(ratios.back).not.toBe("rgba(0, 0, 0, 0)");
    expect(ratios.name).toBeGreaterThan(4.5);
    expect(ratios.tag).toBeGreaterThan(4.5);
    expect(ratios.outside).toBeGreaterThan(4.5);
    expect(ratios.border).toBeGreaterThan(3);
  }
});

test("what is being dragged can be removed, or undone, before it is dropped", async () => {
  const { folder, page } = await openProject(framed);
  await carry(page, RATES, -100, 20);
  await page.keyboard.press("Delete");
  await box(page, RATES).waitFor({ state: "detached" });
  await page.mouse.up();
  await box(page, IN_LOJA).waitFor();
  await carry(page, LOJA, 50, 20);
  await page.keyboard.press("Delete");
  await box(page, LOJA).waitFor({ state: "detached" });
  await page.mouse.up();
  await box(page, SHOP).waitFor();
  await expect.poll(() => diagramIn(folder).projects).toEqual([{ id: "estoque", name: "Estoque" }]);
});

test("a new project for a box of another one is a frame apart, and the box goes with it", async () => {
  const { folder, page } = await openProject(framed);
  await typeFor(page, IN_LOJA, "project: Checkout");
  await box(page, "System shop, build, project Checkout").waitFor();
  await expect.poll(() => membersIn(folder)).toEqual({ shop: "checkout", stock: "estoque" });
  const inner = await boundsOf(page, /^Project Checkout/);
  for (const other of [LOJA, /^Project Estoque/]) {
    const frame = await boundsOf(page, other);
    const isApart =
      inner.x > frame.x + frame.width || inner.x + inner.width < frame.x || inner.y > frame.y + frame.height || inner.y + inner.height < frame.y;
    expect(isApart).toBe(true);
  }
});

test("a frame that grows around what it takes also takes what it covers then", async () => {
  // The middle of "wide" is in the new size, and its end is over "far".
  const { folder, page } = await openProject({
    formatVersion: 1,
    name: "Test",
    projects: [loja],
    elements: [{ id: "wide", type: "system", name: "wide" }],
    shapes: [{ id: "far", shape: "circle", text: "x" }],
    layout: { loja: { x: 0, y: 0, width: 300, height: 400 }, wide: { x: 340, y: 60 }, far: { x: 480, y: 250 } },
  });
  await resize(page, LOJA, 200, 0);
  await expect.poll(() => membersIn(folder)).toEqual({ wide: "loja", far: "loja" });
});

const around = { ...plain, projects: [loja], elements: [{ ...shop, project: "loja" }, stock, rates] };

test("a line that puts a box where it is already saves no places", async () => {
  const { folder, page } = await openProject(around);
  await typeFor(page, IN_LOJA, "project: Loja");
  await page.keyboard.type("stack: Go");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).elements[0].stack).toBe("Go");
  expect(diagramIn(folder).layout).toEqual(plain.layout);
});

test("a frame that loses its only box stays where it was", async () => {
  const { page } = await openProject(around);
  const { x, y } = await boundsOf(page, LOJA);
  await box(page, IN_LOJA).focus();
  await page.keyboard.press("Delete");
  await box(page, "Project Loja, empty").waitFor();
  const after = await boundsOf(page, "Project Loja, empty");
  expect([Math.round(after.x - x), Math.round(after.y - y)]).toEqual([0, 0]);
});

test("moving a frame saves the places of the others, so that they stay where they are", async () => {
  const { folder, page } = await openProject({ ...framed, layout: undefined });
  const others = ["stock", "rates", "note", "estoque"];
  // In the drawing, and not on the screen: near the edge of the window, a drag moves the view too.
  const placesOf = () => Promise.all(others.map((id) => node(page, id).evaluate((one: HTMLElement) => one.style.transform)));
  const before = await placesOf();
  await drag(page, LOJA, 30, 40);
  await status(page, /^Moved project Loja/);
  expect(await placesOf()).toEqual(before);
  await expect.poll(() => Object.keys(diagramIn(folder).layout ?? {}).sort()).toEqual(["estoque", "loja", "note", "rates", "shop", "stock"]);
});
