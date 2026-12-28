import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { breakFile, drawingFitted, newPage, openCanvas, openDecisions, serveCanvas } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const palette = (page: Page) => page.getByRole("region", { name: "Shapes" });
const shape = (page: Page, name: string) => palette(page).getByRole("button", { name, exact: true });
const newName = (page: Page) => page.getByRole("textbox", { name: "New name" });
const textIn = (folder: string) => readFileSync(join(folder, "test.boxspec.json"), "utf8");
const elementsIn = (folder: string) => JSON.parse(textIn(folder)).elements;

const SHOP = "System shop, build";
const shop = {
  formatVersion: 1,
  name: "Test",
  elements: [
    { id: "shop", type: "system", name: "shop", items: [{ id: "part", type: "component", name: "Part" }] },
    { id: "rates", type: "database", name: "rates" },
  ],
  layout: { shop: { x: 0, y: 0 }, rates: { x: 0, y: 300 } },
};

async function openShop(diagram: object = shop) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page, stop } = await openCanvas(folder, "test.boxspec.json");
  await box(page, SHOP).waitFor();
  return { folder, page, stop };
}

interface Place {
  x: number;
  y: number;
}

/** Takes a shape from the palette to a place of the screen, with the mouse still down. */
async function dragShape(page: Page, name: string, to: Place) {
  await shape(page, name).scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await shape(page, name).boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
}

async function dropShape(page: Page, name: string, to: Place) {
  await dragShape(page, name, to);
  await page.mouse.up();
}

/** In the heading of a system. */
async function placeIn(page: Page, name: string): Promise<Place> {
  const { x, y } = (await box(page, name).boundingBox())!;
  return { x: x + 30, y: y + 12 };
}

/** Beside the boxes, where the drawing has nothing. */
async function emptyPlace(page: Page): Promise<Place> {
  const { x, y, width } = (await box(page, SHOP).boundingBox())!;
  return { x: x + width + 130, y: y + 90 };
}

/** What the design says that each shape creates. */
const TABLE: [shape: string, outside: object | undefined, inside: object | undefined][] = [
  ["API", { type: "system", name: "api", kind: "api" }, { type: "component", name: "api", kind: "api" }],
  ["Worker", { type: "system", name: "worker", kind: "worker" }, { type: "component", name: "worker", kind: "worker" }],
  ["DAG", { type: "system", name: "dag", kind: "dag" }, { type: "component", name: "dag", kind: "dag" }],
  ["Frontend", { type: "system", name: "frontend", kind: "frontend" }, { type: "component", name: "frontend", kind: "frontend" }],
  ["Agent", { type: "system", name: "agent", kind: "agent" }, { type: "component", name: "agent", kind: "agent" }],
  ["System", { type: "system", name: "system" }, undefined],
  ["Database", { type: "database", name: "database" }, { type: "database", name: "database" }],
  ["Queue", { type: "queue", name: "queue" }, { type: "queue", name: "queue" }],
  ["Table", { type: "table", name: "table" }, undefined],
  ["Dataset / feature store", { type: "dataset", name: "dataset" }, undefined],
  ["Model registry", { type: "modelRegistry", name: "modelRegistry" }, undefined],
  ["Vector store", { type: "vectorStore", name: "vectorStore" }, undefined],
  ["Model", undefined, { type: "model", name: "model" }],
  ["Training", undefined, { type: "training", name: "training" }],
  ["Evaluation", undefined, { type: "evaluation", name: "evaluation" }],
  ["Monitoring", undefined, { type: "monitoring", name: "monitoring" }],
  ["LLM", undefined, { type: "llm", name: "llm" }],
  ["Prompt", undefined, { type: "prompt", name: "prompt" }],
  ["Endpoint", undefined, { type: "endpoint", name: "GET /path" }],
  ["Tool", undefined, { type: "tool", name: "tool" }],
  ["Component", undefined, { type: "component", name: "component" }],
];
const outside = TABLE.flatMap(([name, created]) => (created ? [[name, created] as const] : []));
const inside = TABLE.flatMap(([name, , created]) => (created ? [[name, created] as const] : []));

test.each(outside)("dropping each shape creates what the table says: %s in the drawing", async (name, created) => {
  const { folder, page } = await openShop();
  const place = await emptyPlace(page);
  const { x, y, width } = (await box(page, SHOP).boundingBox())!;
  await dropShape(page, name, place);
  await expect.poll(() => elementsIn(folder)).toEqual([...shop.elements, { id: expect.any(String), ...created }]);
  const { id } = elementsIn(folder)[2];
  const { layout } = JSON.parse(textIn(folder));
  expect(layout).toEqual({ ...shop.layout, [id]: { x: expect.any(Number), y: expect.any(Number) } });

  // Where it was dropped, with the mouse in the middle of the box, on the screen and in the file.
  const drawn = (await page.locator(`[data-id="${id}"]`).boundingBox())!;
  expect(Math.abs(drawn.x + drawn.width / 2 - place.x)).toBeLessThan(2);
  expect(Math.abs(drawn.y + drawn.height / 2 - place.y)).toBeLessThan(2);
  const zoom = width / 250; // The width of a box with a short name.
  expect(Math.abs(layout[id].x - (drawn.x - x) / zoom)).toBeLessThan(2);
  expect(Math.abs(layout[id].y - (drawn.y - y) / zoom)).toBeLessThan(2);
});

test.each(inside)("dropping each shape creates what the table says: %s in a system", async (name, created) => {
  const { folder, page } = await openShop();
  await dropShape(page, name, await placeIn(page, SHOP));
  const [system, rates] = shop.elements;
  await expect.poll(() => elementsIn(folder)).toEqual([
    { ...system, items: [...system!.items!, { id: expect.any(String), ...created }] },
    rates,
  ]);
  expect(JSON.parse(textIn(folder)).layout).toEqual(shop.layout);
});

const refusal = (page: Page, text: string | RegExp) => page.getByRole("alert").getByText(text).waitFor();
const INSIDE = "goes inside a system. Drop it on one, or select one first.";

test.each([
  ["Endpoint", `An endpoint ${INSIDE}`],
  ["Tool", `A tool ${INSIDE}`],
  ["Component", `A component ${INSIDE}`],
  ["Model", `A model ${INSIDE}`],
  ["Training", `A training ${INSIDE}`],
  ["Evaluation", `An evaluation ${INSIDE}`],
  ["Monitoring", `A monitoring ${INSIDE}`],
  ["LLM", `A llm ${INSIDE}`],
  ["Prompt", `A prompt ${INSIDE}`],
])("a shape that only goes inside a system is refused outside, with the reason: %s", async (name, reason) => {
  const { folder, page } = await openShop();
  await dragShape(page, name, await emptyPlace(page));
  // The author knows it before the drop.
  await page.getByText(reason).waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
  await page.mouse.up();
  await refusal(page, reason);
  await page.getByRole("button", { name: "Close message" }).click();
  expect(await page.getByRole("alert").count()).toBe(0);

  // The same for a click, with nothing selected.
  await shape(page, name).click();
  await refusal(page, reason);
  await page.waitForLoadState("networkidle");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
});

const SHARED_OUTSIDE = "does not go inside a system. Drop it outside, or select nothing first.";

test.each([
  ["Dataset / feature store", `A dataset / feature store ${SHARED_OUTSIDE}`],
  ["Model registry", `A model registry ${SHARED_OUTSIDE}`],
  ["Vector store", `A vector store ${SHARED_OUTSIDE}`],
  ["Table", `A table ${SHARED_OUTSIDE}`],
])("an ML shared resource is refused inside a system, with the reason: %s", async (name, reason) => {
  const { folder, page } = await openShop();
  await dragShape(page, name, await placeIn(page, SHOP));
  await page.getByText(reason).waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
  await page.mouse.up();
  await refusal(page, reason);
  await page.getByRole("button", { name: "Close message" }).click();

  await box(page, SHOP).focus();
  await shape(page, name).click();
  await refusal(page, reason);
  await page.waitForLoadState("networkidle");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
});

test("a system is refused inside another one, with the reason", async () => {
  const { folder, page } = await openShop();
  const reason = "A system does not go inside another one. Drop it outside, or select nothing first.";
  await dragShape(page, "System", await emptyPlace(page));
  await page.getByText("New system", { exact: true }).waitFor();
  const { x, y } = await placeIn(page, SHOP);
  await page.mouse.move(x, y);
  await page.getByText(reason).waitFor();
  expect(await box(page, SHOP).getAttribute("class")).not.toContain("drop-target");
  await page.mouse.up();
  await refusal(page, reason);
  await page.getByRole("button", { name: "Close message" }).click();

  // The same for a click with a system selected, or one of its items.
  for (const name of [SHOP, "Component Part of shop, build"]) {
    await box(page, name).focus();
    await shape(page, "System").click();
    await refusal(page, reason);
  }
  await page.waitForLoadState("networkidle");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
  await box(page, SHOP).focus();
  await page.keyboard.press("Escape");
  await shape(page, "System").click();
  await expect.poll(() => elementsIn(folder)[2]).toEqual({ id: "system", type: "system", name: "system" });
});

test("while a shape is dragged, the page shows what a drop would do", async () => {
  const { folder, page } = await openShop();
  await dragShape(page, "Worker", await emptyPlace(page));
  await page.getByText("New Worker system", { exact: true }).waitFor();
  const { x, y } = await placeIn(page, SHOP);
  await page.mouse.move(x, y);
  await page.getByText("Worker component of shop", { exact: true }).waitFor();
  expect(await box(page, SHOP).getAttribute("class")).toContain("drop-target");
  // Nothing happens outside the drawing, nor after Escape.
  const panel = (await page.getByRole("complementary").boundingBox())!;
  await page.mouse.move(panel.x + 40, panel.y + 200);
  await page.getByText("Worker component of shop").waitFor({ state: "hidden" });
  expect(await box(page, SHOP).getAttribute("class")).not.toContain("drop-target");
  await page.mouse.up();
  await dragShape(page, "Worker", { x, y });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  // Back in the palette, it is not a click either.
  await dragShape(page, "Worker", { x, y });
  const back = (await shape(page, "Worker").boundingBox())!;
  await page.mouse.move(back.x + 10, back.y + 10);
  await page.mouse.up();
  await page.waitForLoadState("networkidle");
  expect(await newName(page).count()).toBe(0);
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
  // And the next key is not taken for the end of a drag.
  await shape(page, "Worker").press("Enter");
  await newName(page).waitFor();
});

/** Goes on with Tab until the keyboard is at something. */
async function tabTo(page: Page, name: string) {
  for (let count = 0; count < 80; count++) {
    const label = "(document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent)";
    if ((await page.evaluate(label)) === name) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${name}`);
}

test("a shape can be added with the keyboard only", async () => {
  const { folder, page } = await openShop();
  await tabTo(page, "Rectangle");
  // Generic is first: Rectangle, Circle, Triangle, Diamond, Project, then API, Worker.
  for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowDown"]) await page.keyboard.press(key);
  expect(await page.evaluate("document.activeElement.textContent")).toBe("API");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  // The name is ready to be typed, over the one that it has for now.
  await expect.poll(() => newName(page).evaluate((input: any) => input.value.slice(input.selectionStart, input.selectionEnd))).toBe("worker");
  await page.keyboard.type("stock-sync");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementsIn(folder)[2]).toEqual({ id: "worker", type: "system", name: "stock-sync", kind: "worker" });
  await expect.poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("System stock-sync, build");

  // With a system selected, it goes inside. Up and down go from one row to another.
  await tabTo(page, "Worker");
  await page.keyboard.press("ArrowUp"); // Generic is the first group, above Systems.
  expect(["Rectangle", "Circle", "Triangle", "Diamond", "Project"]).toContain(
    await page.evaluate("document.activeElement.textContent"),
  );
  await page.keyboard.press("ArrowDown");
  for (let step = 0; step < 6 && (await page.evaluate("document.activeElement.textContent")) !== "Worker"; step++) {
    await page.keyboard.press("ArrowRight");
  }
  expect(await page.evaluate("document.activeElement.textContent")).toBe("Worker");
  // Down through Data and ML / MLOps, then to Inside a system.
  for (let count = 0; count < 7; count++) await page.keyboard.press("ArrowDown");
  expect(await page.evaluate("document.activeElement.textContent")).toBe("Endpoint");
  await page.keyboard.press("Enter");
  await page.keyboard.type("GET /health");
  await page.keyboard.press("Enter");
  // The next one goes beside the item that is selected now.
  await tabTo(page, "Endpoint");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await page.keyboard.type("find_stock");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementsIn(folder)[2].items).toEqual([
    { id: "get-path", type: "endpoint", name: "GET /health" },
    { id: "tool", type: "tool", name: "find_stock" },
  ]);
});

test("a name is typed right after the drop, and Escape keeps the one that the box has", async () => {
  const { folder, page } = await openShop();
  const before = textIn(folder);
  await dropShape(page, "API", await emptyPlace(page));
  await expect.poll(() => newName(page).evaluate((input) => input === input.ownerDocument.activeElement)).toBe(true);
  await page.keyboard.type("orders-api");
  await page.keyboard.press("Escape");
  await expect.poll(() => elementsIn(folder).length).toBe(3);
  expect(elementsIn(folder)[2].name).toBe("api");
  await box(page, "System api, build").waitFor();
  // Creating and placing it is one step.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => textIn(folder)).toBe(before);
});

test("a name that was not accepted is solved before another box is added", async () => {
  const { folder, page } = await openShop({ ...shop, elements: [...shop.elements, { id: "x", type: "system", name: "sales" }] });
  const before = textIn(folder);
  await box(page, "System sales, build").focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("shop"); // Another system has this name.
  await shape(page, "Queue").click();
  await refusal(page, "The name typed for sales was not accepted. Solve that before adding a shape.");
  await expect.poll(() => newName(page).evaluate((input) => input === input.ownerDocument.activeElement)).toBe(true);
  expect(await newName(page).inputValue()).toBe("shop");
  expect(textIn(folder)).toBe(before);

  await page.keyboard.press("Escape");
  await shape(page, "Queue").click();
  await expect.poll(() => newName(page).inputValue()).toBe("queue");
});

test("names of new boxes are never repeated", async () => {
  const elements = [...shop.elements, { id: "x", type: "system", name: "API" }];
  const { folder, page } = await openShop({ ...shop, elements });
  await shape(page, "API").click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape"); // Nothing selected, so the next one also goes to the drawing.
  await shape(page, "API").click();
  await expect.poll(() => elementsIn(folder).map(({ name }: { name: string }) => name)).toEqual(["shop", "rates", "API", "api-2", "api-3"]);
});

test("a drop is where the mouse is, whatever the zoom, and boxes without a position stay where they are", async () => {
  const { layout, ...withoutPositions } = shop;
  const { folder, page } = await openShop(withoutPositions);
  for (let count = 0; count < 2; count++) await page.getByRole("button", { name: "Zoom Out" }).click();
  const place = await emptyPlace(page);
  await page.mouse.move(place.x, place.y);
  await page.mouse.wheel(-40, -30); // Moves the view.
  const places = async () => [await box(page, SHOP).boundingBox(), await box(page, "Shared database rates, build").boundingBox()];
  await page.waitForTimeout(200);
  const before = await places();
  await dropShape(page, "Queue", place);
  await box(page, "Shared queue queue, build").waitFor();
  const { x, y, width, height } = (await box(page, "Shared queue queue, build").boundingBox())!;
  expect([Math.abs(x + width / 2 - place.x) < 2, Math.abs(y + height / 2 - place.y) < 2]).toEqual([true, true]);
  expect(await places()).toEqual(before);
  await expect.poll(() => Object.keys(JSON.parse(textIn(folder)).layout ?? {}).sort()).toEqual(["queue", "rates", "shop"]);
});

test("the first shape of an empty diagram stays where it is dropped", async () => {
  const folder = tempFolder();
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.getByText("This diagram is empty.").waitFor();
  const place = { x: 600, y: 300 };
  await dropShape(page, "Agent", place);
  await page.keyboard.type("support");
  await page.keyboard.press("Enter");
  const created = box(page, "System support, build");
  await created.waitFor();
  const { y, height } = (await created.boundingBox())!;
  expect(Math.abs(y + height / 2 - place.y)).toBeLessThan(2);
  expect(await page.getByRole("button", { name: /^Zoom \d+%/ }).innerText()).toBe("100%");
});

test("a shape dropped on a collapsed system opens it, in the same step", async () => {
  const layout = { ...shop.layout, shop: { x: 0, y: 0, collapsed: true } };
  const { folder, page } = await openShopCollapsed({ ...shop, layout });
  const before = textIn(folder);
  await dropShape(page, "Tool", await placeIn(page, "System shop, build, collapsed"));
  await box(page, "Tool tool of shop, build").waitFor();
  await expect.poll(() => JSON.parse(textIn(folder)).layout.shop).toEqual({ x: 0, y: 0 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => textIn(folder)).toBe(before);
});

async function openShopCollapsed(diagram: object) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await box(page, "System shop, build, collapsed").waitFor();
  return { folder, page };
}

test("a shape dropped on an item goes to its system, and in an existing system it also exists", async () => {
  const [system, ...others] = shop.elements;
  const { folder, page } = await openShopAs({ ...shop, elements: [{ ...system, status: "existing" }, ...others] }, "System shop, existing");
  await dropShape(page, "Endpoint", await placeIn(page, "Component Part of shop, existing"));
  await box(page, "Endpoint GET /path of shop, existing").waitFor();
  await expect.poll(() => elementsIn(folder)[0].items[1]).toEqual({ id: "get-path", type: "endpoint", name: "GET /path" });
});

async function openShopAs(diagram: object, name: string) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await box(page, name).waitFor();
  return { folder, page };
}

test("Generic is the first group, then the other groups keep their order", async () => {
  const { page } = await openShop();
  const titles = await palette(page)
    .locator("section[aria-label]")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  expect(titles).toEqual(["Generic", "Systems", "Data", "ML / MLOps", "Inside a system"]);
  expect(await palette(page).getByRole("region", { name: "Generic" }).locator(".shape").allInnerTexts()).toEqual([
    "Rectangle",
    "Circle",
    "Triangle",
    "Diamond",
    "Project",
  ]);
});

test("searching shows only the shapes that match", async () => {
  const { folder, page } = await openShop();
  const search = palette(page).getByRole("searchbox", { name: "Search shapes" });
  const names = () => palette(page).locator(".shape").allInnerTexts();
  expect(await names()).toEqual(["Rectangle", "Circle", "Triangle", "Diamond", "Project", ...TABLE.map(([name]) => name)]);
  await search.fill("que");
  expect(await names()).toEqual(["Queue"]);
  await search.fill("post"); // By what else the author may call it.
  expect(await names()).toEqual(["Database", "Endpoint"]);
  await search.fill("feature");
  expect(await names()).toEqual(["Dataset / feature store"]);
  await search.fill("tokens");
  expect(await names()).toEqual(["LLM"]);
  await search.fill("embed");
  expect(await names()).toEqual(["Vector store"]);
  await search.fill("dataframe");
  expect(await names()).toEqual(["Table"]);
  await search.fill("nothing like it");
  await palette(page).getByText("No shape matches “nothing like it”.").waitFor();
  expect(await names()).toEqual([]);

  // A closed group does not hide what is searched for.
  await search.fill("");
  await palette(page).getByRole("button", { name: "Data", exact: true }).click();
  expect(await names()).not.toContain("Queue");
  await search.fill("QUEUE");
  await page.keyboard.press("Enter"); // Goes to the shape, and the next one adds it.
  await page.keyboard.press("Enter");
  await expect.poll(() => elementsIn(folder).at(-1)).toEqual({ id: "queue", type: "queue", name: "queue" });
});

const ML_GROUP = [
  "Dataset / feature store",
  "Model registry",
  "Vector store",
  "Model",
  "Training",
  "Evaluation",
  "Monitoring",
  "LLM",
  "Prompt",
];

test("the ML / MLOps group lists the new types, grouped by family", async () => {
  const { page } = await openShop();
  const group = palette(page).getByRole("region", { name: "ML / MLOps" });
  await group.waitFor();
  expect(await palette(page).getByRole("button", { name: "ML / MLOps", exact: true }).getAttribute("aria-expanded")).toBe("true");
  expect(await group.locator(".shape").allInnerTexts()).toEqual(ML_GROUP);
  expect(await group.getByText("Data & registry").count()).toBe(1);
  expect(await group.getByText("Model lifecycle").count()).toBe(1);
  expect(await group.getByText("GenAI").count()).toBe(1);
  // Inference stays the existing endpoint, in Inside a system.
  expect(await palette(page).getByRole("region", { name: "Inside a system" }).locator(".shape").allInnerTexts()).toEqual([
    "Endpoint",
    "Tool",
    "Component",
  ]);
  expect(await group.getByRole("button", { name: "Endpoint", exact: true }).count()).toBe(0);
});

test("the table has its own grid drawing, not the dataset one", async () => {
  const { page } = await openShopAs(
    {
      formatVersion: 1,
      name: "Test",
      elements: [
        { id: "shop", type: "system", name: "shop" },
        { id: "ds", type: "dataset", name: "offers" },
        { id: "tb", type: "table", name: "orders" },
      ],
    },
    "System shop, build",
  );
  const drawingOf = async (id: string) => {
    const icon = page.locator(`.react-flow__node[data-id="${id}"]`).getByRole("img");
    return { name: await icon.getAttribute("aria-label"), icon: await icon.innerHTML(), look: await icon.getAttribute("class") };
  };
  const dataset = await drawingOf("ds");
  const table = await drawingOf("tb");
  expect(table.name).toBe("Table");
  expect(table.icon).not.toBe(dataset.icon);
  expect(table.look).toContain("solid");
  expect(table.look).toContain("look-table");

  const data = palette(page).getByRole("region", { name: "Data" });
  expect(await data.locator(".shape").allInnerTexts()).toEqual(["Database", "Queue", "Table"]);
  expect(await shape(page, "Table").locator("svg").innerHTML()).toBe(table.icon);
  expect(await shape(page, "Table").locator("svg").innerHTML()).not.toBe(await shape(page, "Dataset / feature store").locator("svg").innerHTML());

  await page.locator('.react-flow__node[data-id="tb"]').focus();
  const inspector = page.getByRole("complementary").locator("header .shape-icon");
  expect(await inspector.innerHTML()).toBe(table.icon);
  expect(await inspector.getAttribute("class")).toContain("look-table");
});

test("each ML type has its own drawing, not the component one", async () => {
  const items = ["model", "training", "evaluation", "monitoring", "llm", "prompt"].map((type) => ({
    id: `i-${type}`,
    type,
    name: `i-${type}`,
  }));
  const elements = [
    { id: "shop", type: "system", name: "shop", items: [{ id: "part", type: "component", name: "Part" }, ...items] },
    { id: "ds", type: "dataset", name: "offers" },
    { id: "reg", type: "modelRegistry", name: "models" },
    { id: "vs", type: "vectorStore", name: "explanations" },
  ];
  const { page } = await openShopAs({ formatVersion: 1, name: "Test", elements }, "System shop, build");
  const boxAt = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
  const drawingOf = async (id: string) => {
    const icon = boxAt(id).getByRole("img");
    return { name: await icon.getAttribute("aria-label"), icon: await icon.innerHTML(), look: await icon.getAttribute("class") };
  };
  const component = await drawingOf("part");
  expect(component.name).toBe("Component");

  const drawn = await Promise.all(["ds", "reg", "vs", ...items.map(({ id }) => id)].map(drawingOf));
  expect(drawn.map(({ name }) => name)).toEqual(ML_GROUP);
  expect(drawn.every(({ icon }) => icon !== component.icon)).toBe(true);
  expect(new Set(drawn.map(({ icon }) => icon)).size).toBe(9);
  expect(drawn.slice(0, 3).every(({ look }) => look?.includes("solid"))).toBe(true);
  expect(drawn.slice(3).every(({ look }) => look?.includes("soft"))).toBe(true);

  const paletteIcons = await Promise.all(ML_GROUP.map(async (name) => shape(page, name).locator("svg").innerHTML()));
  const componentTile = await shape(page, "Component").locator("svg").innerHTML();
  expect(paletteIcons).toEqual(drawn.map(({ icon }) => icon));
  expect(paletteIcons.every((icon) => icon !== componentTile)).toBe(true);
});

test("each kind of box has its own drawing and name for a screen reader", async () => {
  const kinds = ["api", "worker", "dag", "frontend", "agent"];
  const items = [
    ...kinds.map((kind) => ({ id: `c-${kind}`, type: "component", name: `c-${kind}`, kind })),
    ...["endpoint", "tool", "component", "database", "queue"].map((type) => ({ id: `i-${type}`, type, name: `i-${type}` })),
  ];
  const elements = [
    { id: "plain", type: "system", name: "plain", items },
    ...kinds.map((kind) => ({ id: kind, type: "system", name: kind, kind })),
    { id: "cron", type: "system", name: "cron", kind: "cron" },
    { id: "db", type: "database", name: "db" },
    { id: "queue", type: "queue", name: "queue" },
  ];
  const { folder, page } = await openShopAs({ formatVersion: 1, name: "Test", elements }, "System plain, build");
  const boxAt = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
  const drawingOf = async (id: string) => {
    const icon = boxAt(id).getByRole("img");
    const border = boxAt(id).locator(".outline");
    return {
      name: await icon.getAttribute("aria-label"),
      spoken: await boxAt(id).getAttribute("aria-roledescription"),
      icon: await icon.innerHTML(),
      // The forms, whatever the size.
      border: (await border.count()) ? (await border.innerHTML()).replace(/-?\d+(\.\d+)?/g, "0") : undefined,
    };
  };
  const systems = await Promise.all([...kinds, "plain", "db", "queue"].map(drawingOf));
  expect(systems.map(({ name }) => name)).toEqual(["API", "Worker", "DAG", "Frontend", "Agent", "System", "Database", "Queue"]);
  expect(systems.map(({ spoken }) => spoken)).toEqual([
    ...kinds.map((kind) => `${kind} system`),
    "system",
    "shared database",
    "shared queue",
  ]);
  expect(new Set(systems.map(({ icon }) => icon)).size).toBe(8);
  expect(new Set(systems.map(({ border }) => border)).size).toBe(8);

  const inside = await Promise.all(items.map(({ id }) => drawingOf(id)));
  expect(inside.map(({ name }) => name)).toEqual(["API", "Worker", "DAG", "Frontend", "Agent", "Endpoint", "Tool", "Component", "Database", "Queue"]);
  expect(new Set(inside.map(({ icon }) => icon)).size).toBe(10);
  expect(inside[1]!.spoken).toBe("worker component");

  // Any other kind has the common drawing, and a box changes its drawing with its kind.
  expect(await drawingOf("cron")).toEqual({ ...systems[5], spoken: "cron system" });
  await boxAt("cron").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("kind: Worker");
  await page.keyboard.press("Enter");
  await expect.poll(() => elementsIn(folder)[6].kind).toBe("Worker");
  expect(await drawingOf("cron")).toMatchObject({ name: "Worker", icon: systems[1]!.icon, border: systems[1]!.border });
});

const fields = (page: Page) => page.getByRole("complementary");
const toggle = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("the palette and the panel can be closed and opened", async () => {
  const { page } = await openShop();
  await toggle(page, "Close shapes").click();
  await palette(page).waitFor({ state: "hidden" });
  await toggle(page, "Fields panel").click();
  await fields(page).waitFor({ state: "hidden" });
  await page.reload();
  await box(page, SHOP).waitFor();
  expect([await palette(page).count(), await fields(page).count()]).toEqual([0, 0]);
  expect(await toggle(page, "Shapes panel").getAttribute("aria-pressed")).toBe("false");

  await toggle(page, "Shapes panel").click();
  await toggle(page, "Fields panel").click();
  await page.reload();
  await palette(page).waitFor();
  await fields(page).waitFor();
});

test("a browser that keeps nothing still lets the panels close", async () => {
  const { page } = await openShop();
  await page.addInitScript(() => {
    const deny = () => {
      throw new Error("denied");
    };
    Object.defineProperty(document, "cookie", { get: deny, set: deny });
  });
  await page.reload();
  await box(page, SHOP).waitFor();
  await toggle(page, "Close shapes").click();
  await palette(page).waitFor({ state: "hidden" });
});

test("a click on a box or an arrow opens the fields that were closed, to change what is there", async () => {
  const RATES = "Shared database rates, build";
  const { folder, page } = await openShop({
    ...shop,
    relations: [{ id: "reads", from: "shop", to: "rates" }],
    layout: { shop: { x: 0, y: 0 }, rates: { x: 900, y: 0 } },
  });
  await toggle(page, "Close fields").click();
  await fields(page).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Fit View" }).click();

  await box(page, RATES).click();
  const technology = fields(page).getByLabel("Technology", { exact: true });
  await technology.waitFor();
  // The fields would cover a box at this side.
  await expectFree(page, RATES);
  await technology.fill("MySQL");
  await technology.press("Enter");
  await expect.poll(() => elementsIn(folder)[1].technology).toBe("MySQL");

  // Closed again, it stays closed until the next click on something.
  await toggle(page, "Close fields").click();
  await page.locator(".react-flow__pane").click({ position: { x: 640, y: 60 } });
  expect(await fields(page).count()).toBe(0);
  await page.locator('.react-flow__edge[data-id="reads"] .react-flow__edge-interaction').click({ force: true });
  await page.getByRole("complementary", { name: "Fields of relation shop -> rates" }).waitFor();
});

test("what draws or goes from box to box leaves the fields closed", async () => {
  const RATES = "Shared database rates, build";
  const { folder, page } = await openShop();
  await toggle(page, "Close fields").click();
  await fields(page).waitFor({ state: "hidden" });

  const { x, y } = await placeIn(page, RATES);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => JSON.parse(textIn(folder)).layout?.rates).not.toEqual((shop as any).layout?.rates);
  expect(await fields(page).count()).toBe(0);

  await tabTo(page, SHOP);
  expect(await fields(page).count()).toBe(0);

  await toggle(page, "Link two boxes").click();
  await box(page, "Component Part of shop, build").click();
  await box(page, RATES).click();
  await expect.poll(() => relationsIn(folder)?.length).toBe(1);
  expect(await fields(page).count()).toBe(0);

  await toggle(page, "Repeat a style on other boxes").click();
  await box(page, RATES).click();
  expect(await fields(page).count()).toBe(0);
});

test("an open decision and F4 open the panel that was closed, and what was refused there stays in sight", async () => {
  const { page } = await openShop();
  const focused = () => page.evaluate("document.activeElement.getAttribute('aria-label')");
  await box(page, SHOP).focus();
  await fields(page).getByLabel("Name", { exact: true }).fill(" ");
  await toggle(page, "Close fields").click();
  await fields(page).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "name of system shop" }).click();
  await expect.poll(focused).toBe("Name");
  expect(await fields(page).getByLabel("Name", { exact: true }).inputValue()).toBe(" ");
  await fields(page).getByRole("button", { name: "Discard Name" }).click();

  await toggle(page, "Close fields").click();
  await openDecisions(page);
  await page.getByRole("button", { name: "rates: owner not defined" }).click();
  await expect.poll(focused).toBe("Owner");
  await toggle(page, "Close fields").click();
  await box(page, SHOP).focus();
  await page.keyboard.press("F4");
  await expect.poll(focused).toBe("Stack");
});

test("a drop while the file is in conflict changes nothing and says why", async () => {
  const { folder, page } = await openShop();
  // The id that the new box would have is taken.
  const outside = { ...shop, objective: "Vender", elements: [...shop.elements, { id: "api", type: "system", name: "api" }] };
  const putBack = breakFile(folder, "test.boxspec.json");
  const broken = textIn(folder);
  // The page does not know of it yet, so it finds out when it saves.
  await dropShape(page, "API", await placeIn(page, SHOP));
  const conflict = page.getByRole("alert", { name: "The file was changed outside this page." });
  await conflict.getByText('Added component api to shop with {"kind":"api"}.').waitFor();
  // The name being typed is not lost either.
  await page.keyboard.type("orders-api");
  await page.keyboard.press("Enter");
  await conflict.getByText("Renamed component api to orders-api.").waitFor();

  // Now it knows.
  const why = "No shape can be added until the problem above is solved.";
  await dragShape(page, "Queue", await placeIn(page, SHOP));
  await page.getByText(why).waitFor();
  await page.mouse.up();
  await refusal(page, why);
  expect(await box(page, "Queue queue of shop, build").count()).toBe(0);
  expect(textIn(folder)).toBe(broken);

  // The list of texts opens below the notice, and not over it.
  await page.getByRole("banner").getByRole("button", { name: "Copy", exact: true }).click();
  const notice = (await conflict.boundingBox())!;
  expect((await page.getByRole("group", { name: "Text of each system" }).boundingBox())!.y).toBeGreaterThan(notice.y + notice.height);
  await page.keyboard.press("Escape");

  putBack(JSON.stringify(outside, null, 2));
  await conflict.getByRole("button", { name: "Reload" }).click();
  await page.getByText(why).waitFor({ state: "hidden" });
  await page.getByRole("alert", { name: "These changes are not in the file." }).getByText("Renamed component api to orders-api.").waitFor();
});

/** The part of the drawing that no panel covers. */
async function freeArea(page: Page) {
  const left = (await palette(page).boundingBox())!;
  const right = (await fields(page).boundingBox())!;
  const line = (await page.locator(".quick-line").boundingBox())!;
  const area = (await page.getByRole("main").boundingBox())!;
  return { left: left.x + left.width, right: right.x, top: area.y, bottom: line.y };
}

async function expectFree(page: Page, name: string) {
  await expect
    .poll(async () => {
      const { left, right, top, bottom } = await freeArea(page);
      const { x, y, width, height } = (await box(page, name).boundingBox())!;
      return x >= left && y >= top && x + width <= right && y + height <= bottom;
    })
    .toBe(true);
}

test("the panels never cover the drawing when it is opened, nor a box that gets the keyboard", async () => {
  const layout = { shop: { x: 0, y: 0 }, rates: { x: 600, y: 1800 } };
  const { page } = await openShop({ ...shop, layout });
  const RATES = "Shared database rates, build";
  await expectFree(page, SHOP);
  await expectFree(page, RATES);
  for (let count = 0; count < 3; count++) await page.getByRole("button", { name: "Zoom In" }).click();
  await tabTo(page, SHOP);
  await expectFree(page, SHOP);
  await tabTo(page, RATES);
  await expectFree(page, RATES);
  await page.getByRole("button", { name: "Fit View" }).click();
  await expectFree(page, SHOP);
  await expectFree(page, RATES);

  // Nor does what the page says at the top.
  await toggle(page, "Link two boxes").click();
  await page.getByRole("button", { name: "Fit View" }).click();
  const hint = (await page.getByText("Choose the box where the relation starts").boundingBox())!;
  await expect.poll(async () => (await box(page, SHOP).boundingBox())!.y).toBeGreaterThan(hint.y + hint.height);
});

const relationsIn = (folder: string) => JSON.parse(textIn(folder)).relations;

test("with the tool that links, two boxes are chosen with the mouse or the keyboard", async () => {
  const { folder, page } = await openShop();
  const tool = toggle(page, "Link two boxes");
  await tool.click();
  await box(page, "Component Part of shop, build").click();
  await page.getByText("From Part: choose the box where it goes.").waitFor();
  await box(page, "Shared database rates, build").click();
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from: "part", to: "rates" }]);
  // Back to the usual tool, with the new relation selected.
  expect(await tool.getAttribute("aria-pressed")).toBe("false");
  await page.getByRole("complementary", { name: "Fields of relation shop Part -> rates" }).waitFor();

  await tool.press("Enter");
  await box(page, "Shared database rates, build").focus();
  await page.keyboard.press("Enter");
  await box(page, SHOP).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => relationsIn(folder)).toMatchObject([{ from: "part", to: "rates" }, { from: "rates", to: "shop" }]);

  // From any point of a box to any point of another.
  await tool.click();
  const [from, to] = [await placeIn(page, SHOP), await placeIn(page, "Shared database rates, build")];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => relationsIn(folder)?.length).toBe(3);
  expect(relationsIn(folder)[2]).toMatchObject({ from: "shop", to: "rates" });

  await tool.click();
  await page.keyboard.press("Escape");
  expect(await tool.getAttribute("aria-pressed")).toBe("false");
  expect(JSON.parse(textIn(folder)).layout).toEqual(shop.layout);
});

test("with the tool that moves the view, no box moves", async () => {
  const { folder, page } = await openShop();
  await toggle(page, "Move the view").click();
  const before = (await box(page, SHOP).boundingBox())!;
  const { x, y } = await placeIn(page, SHOP);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y + 40, { steps: 5 });
  await page.mouse.up();
  const after = (await box(page, SHOP).boundingBox())!;
  expect(after.x - before.x).toBeGreaterThan(30);
  await page.waitForLoadState("networkidle");
  expect(textIn(folder)).toBe(JSON.stringify(shop, null, 2));
  await fields(page).getByText("Nothing selected").waitFor();
});

test("a finger can drag a shape", async () => {
  const folder = tempFolder();
  writeDiagram(folder, shop);
  const { url } = await serveCanvas(folder, "test.boxspec.json");
  const page = await newPage({ hasTouch: true });
  await page.goto(url);
  await drawingFitted(page);
  await shape(page, "DAG").scrollIntoViewIfNeeded();
  const { x, y } = (await shape(page, "DAG").boundingBox())!;
  const to = await placeIn(page, SHOP);
  const touch = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", ...touchPoints: Place[]) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", { x: x + 20, y: y + 20 });
  for (let step = 1; step <= 6; step++) {
    await send("touchMove", { x: x + 20 + ((to.x - x - 20) * step) / 6, y: y + 20 + ((to.y - y - 20) * step) / 6 });
  }
  await send("touchEnd");
  await expect.poll(() => elementsIn(folder)[0].items[1]).toMatchObject({ type: "component", kind: "dag" });
});

test("drawing goes against nothing in the security policy of the page", async () => {
  const { page } = await openShop();
  const complaints: string[] = [];
  page.on("console", (message) => complaints.push(message.text()));
  page.on("pageerror", (error) => complaints.push(error.message));
  await dropShape(page, "Agent", await emptyPlace(page));
  await page.keyboard.type("support");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await page.keyboard.press("Escape");
  await openDecisions(page);
  await toggle(page, "Close shapes").click();
  expect(complaints).toEqual([]);
});
