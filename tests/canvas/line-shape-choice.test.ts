/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { openCanvas } from "./canvas.js";

const read = (folder: string) => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8"));
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const drawn = (page: Page, id: string) => page.locator(`.react-flow__edge[data-id="${id}"]`);
const chooseInView = async (page: Page, name: string) => {
  await page.getByRole("menubar").getByRole("menuitem", { name: "View" }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
};
/** The arrows with a curve that is not only a round corner, those with corners, and those in one straight line. */
const looks = async (page: Page, ...ids: string[]) =>
  Promise.all(
    ids.map(async (id) => {
      const d = (await drawn(page, id).locator(".react-flow__edge-path").getAttribute("d"))!;
      return d.includes("C") ? "curved" : d.includes("Q") ? "elbow" : "straight";
    }),
  );

const diagram = {
  formatVersion: 1,
  name: "Test",
  elements: [
    { id: "shop", type: "system", name: "shop", items: [{ id: "create", type: "endpoint", name: "POST /orders" }, { id: "part", type: "component", name: "OrderService" }] },
    { id: "stock", type: "system", name: "stock" },
    { id: "rates", type: "database", name: "rates" },
  ],
  relations: [
    { id: "reads", from: "create", to: "rates", protocol: "SQL" },
    { id: "calls", from: "create", to: "part" },
  ],
  shapes: [{ id: "check", shape: "diamond", text: "tem estoque?" }],
  flows: [{ id: "starts", from: "part", to: "check", label: "sim" }],
  layout: { shop: { x: 0, y: 0 }, stock: { x: 450, y: 60 }, rates: { x: 900, y: 0 }, check: { x: 500, y: 300 } },
};

async function open(changes: object = {}) {
  const folder = tempFolder();
  writeDiagram(folder, { ...diagram, ...changes });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page };
}

async function select(page: Page, id: string) {
  await drawn(page, id).focus();
  await page.getByRole("group", { name: "Style", exact: true }).waitFor();
}

test("the View menu gives a line shape to the whole drawing, and undo takes it back", async () => {
  const { folder, page } = await open();
  const original = read(folder);
  expect(await looks(page, "reads", "starts")).toEqual(["curved", "curved"]);
  await chooseInView(page, "Elbow");
  await expect.poll(() => read(folder)).toEqual({ ...original, lineShape: "elbow" });
  await expect.poll(() => looks(page, "reads", "starts")).toEqual(["elbow", "elbow"]);
  await chooseInView(page, "Straight");
  await expect.poll(() => looks(page, "reads", "starts")).toEqual(["straight", "straight"]);
  await page.getByRole("menubar").getByRole("menuitem", { name: "View" }).click();
  expect(await page.getByRole("menuitemradio", { name: "Straight" }).getAttribute("aria-checked")).toBe("true");
  await page.keyboard.press("Escape");
  await button(page, "Undo").click();
  await expect.poll(() => read(folder).lineShape).toBe("elbow");
  // The one of always leaves nothing in the file.
  await chooseInView(page, "Curved");
  await expect.poll(() => read(folder)).toEqual(original);
  await expect.poll(() => looks(page, "reads", "starts")).toEqual(["curved", "curved"]);
});

test("the fields of the diagram have the line shape of the drawing", async () => {
  const { folder, page } = await open();
  await page.getByRole("complementary", { name: "Fields of the diagram" }).getByLabel("Line shape").selectOption({ label: "elbow" });
  await expect.poll(() => read(folder).lineShape).toBe("elbow");
  await expect.poll(() => looks(page, "reads")).toEqual(["elbow"]);
});

test("an arrow can have a line shape of its own, repeat it on another one, and go back to the one of the drawing", async () => {
  const { folder, page } = await open({ lineShape: "elbow" });
  const { layout } = read(folder);
  await select(page, "reads");
  await button(page, "More styles").click();
  const own = page.getByRole("region", { name: "Style details" }).getByLabel("Line shape");
  expect(await own.locator("option:checked").innerText()).toBe("as in the drawing: elbow");
  await own.selectOption({ label: "straight" });
  await expect.poll(() => read(folder).layout).toEqual({ ...layout, reads: { lineShape: "straight" } });
  await expect.poll(() => looks(page, "reads", "starts")).toEqual(["straight", "elbow"]);

  await button(page, "Repeat a style on other boxes").click();
  await drawn(page, "starts").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => read(folder).layout.starts).toEqual({ lineShape: "straight" });
  await expect.poll(() => looks(page, "starts")).toEqual(["straight"]);
  await page.keyboard.press("Escape");

  await select(page, "reads");
  await own.selectOption({ label: "as in the drawing: elbow" });
  await expect.poll(() => read(folder).layout).toEqual({ ...layout, starts: { lineShape: "straight" } });
  await expect.poll(() => looks(page, "reads")).toEqual(["elbow"]);
});

test("a box and an arrow inside a system have no line shape to choose", async () => {
  const { page } = await open();
  const own = page.getByRole("region", { name: "Style details" }).getByLabel("Line shape");
  await select(page, "starts");
  await button(page, "More styles").click();
  await own.waitFor();
  await drawn(page, "calls").focus();
  await expect.poll(() => own.count()).toBe(0);
  await page.locator('.react-flow__node[data-id="stock"]').focus();
  await page.getByRole("textbox", { name: "Fill color", exact: true }).waitFor();
  expect(await own.count()).toBe(0);
});

test.each(["elbow", "straight"])("an arrow of a drawing in %s is selected with a click on it, has its color and width, and says what it is", async (lineShape) => {
  const { folder, page } = await open({ lineShape, layout: { ...diagram.layout, reads: { lineColor: "#c6601c", lineType: "dashed", lineWidth: 6 } } });
  const arrow = drawn(page, "reads");
  expect(await arrow.getAttribute("aria-label")).toBe("Relation from shop POST /orders to rates");
  const line = arrow.locator(".react-flow__edge-path");
  expect(await line.evaluate((path) => [getComputedStyle(path).stroke, getComputedStyle(path).strokeWidth])).toEqual(["rgb(198, 96, 28)", "6px"]);
  // The head is at the box where the arrow ends, and points into it.
  const head = await arrow.locator(".arrow-head").evaluate((path: SVGPathElement) => {
    const { x, width } = path.getBBox();
    return { tip: path.getPointAtLength(0).x, right: x + width };
  });
  expect(head.tip).toBe(900);
  expect(Math.round(head.right)).toBe(900);
  // Out of every box, at the start of the line.
  const place = await line.evaluate((path: SVGPathElement) => {
    const { x, y } = path.getPointAtLength(24);
    const at = new DOMPoint(x, y).matrixTransform(path.getScreenCTM()!);
    return { x: at.x, y: at.y };
  });
  await page.mouse.click(place.x, place.y);
  await page.getByRole("complementary", { name: /^Fields of relation/ }).waitFor();
  expect(read(folder).lineShape).toBe(lineShape);
});

test("elbow arrows follow a box that is dragged", async () => {
  const { page, folder } = await open({ lineShape: "elbow" });
  const start = (await page.locator('.react-flow__node[data-id="rates"]').boundingBox())!;
  const tip = async () => (await drawn(page, "reads").locator(".arrow-head").boundingBox())!;
  const before = await tip();
  await page.mouse.move(start.x + 30, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 60, { steps: 4 });
  await expect.poll(async () => Math.round((await tip()).y - before.y)).toBeGreaterThan(30);
  const held = await drawn(page, "reads").locator(".react-flow__edge-path").getAttribute("d");
  await page.mouse.up();
  await expect.poll(() => read(folder).layout.rates.y).toBeGreaterThan(30);
  expect(held).toContain("Q");
  await expect.poll(() => looks(page, "reads")).toEqual(["elbow"]);
});

test.each(["elbow", "straight"])("the text of an arrow is seen inside the frame of a project when the drawing is %s", async (lineShape) => {
  const inside = <Box extends object>(boxes: Box[]) => boxes.map((box) => ({ ...box, project: "loja" }));
  const { elements, shapes } = diagram;
  const { page } = await open({ lineShape, projects: [{ id: "loja", name: "Loja" }], elements: inside(elements), shapes: inside(shapes) });
  for (const text of ["SQL", "sim"]) {
    const label = page.locator(".arrow-text").getByText(text, { exact: true });
    await expect.poll(() => label.evaluate((shown) => getComputedStyle(shown).visibility)).toBe("visible");
    const [own, frame] = [(await label.boundingBox())!, (await page.locator(".react-flow__node-project").boundingBox())!];
    expect(own.y).toBeGreaterThan(frame.y);
    expect(own.y).toBeLessThan(frame.y + frame.height);
  }
});
