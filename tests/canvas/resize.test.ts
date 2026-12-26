import type { Page } from "playwright";
import { expect, test } from "vitest";
import { ordersFolder } from "../cli.js";
import { drawingFitted, openCanvas } from "./canvas.js";

const palette = (page: Page) => page.getByRole("region", { name: "Shapes", exact: true });
const panel = (page: Page) => page.getByRole("complementary");
const paletteHandle = (page: Page) => page.getByRole("separator", { name: "Resize shapes" });
const panelHandle = (page: Page) => page.getByRole("separator", { name: "Resize fields" });
const widthOf = async (box: ReturnType<typeof palette>) => Math.round((await box.boundingBox())!.width);
const stored = (page: Page) =>
  page.evaluate(() => ({
    palette: localStorage.getItem("boxspec-palette-width"),
    panel: localStorage.getItem("boxspec-panel-width"),
  }));

async function dragHandle(page: Page, handle: ReturnType<typeof paletteHandle>, dx: number) {
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
}

test("each side panel starts at its current width, which is the minimum", async () => {
  const { page } = await openCanvas(ordersFolder());
  expect(await widthOf(palette(page))).toBe(248);
  const panelWidth = await widthOf(panel(page));
  expect(panelWidth).toBeGreaterThanOrEqual(288);
  expect(panelWidth).toBeLessThanOrEqual(348);
  expect(await paletteHandle(page).getAttribute("aria-valuemin")).toBe("248");
  expect(Number(await panelHandle(page).getAttribute("aria-valuemin"))).toBe(panelWidth);
  expect(await paletteHandle(page).getAttribute("aria-orientation")).toBe("vertical");
  expect(await panelHandle(page).getAttribute("role")).toBe("separator");
});

test("dragging a handle widens the panel, clamps to the minimum and the maximum, and a double-click resets", async () => {
  const { page } = await openCanvas(ordersFolder());
  const startPalette = await widthOf(palette(page));
  const startPanel = await widthOf(panel(page));

  await dragHandle(page, paletteHandle(page), 80);
  await expect.poll(() => widthOf(palette(page))).toBeGreaterThan(startPalette + 40);
  const widened = await widthOf(palette(page));

  await dragHandle(page, paletteHandle(page), -400);
  await expect.poll(() => widthOf(palette(page))).toBe(startPalette);

  await dragHandle(page, paletteHandle(page), 2000);
  const maxPalette = await widthOf(palette(page));
  const viewport = await page.evaluate(() => innerWidth);
  expect(maxPalette).toBeLessThanOrEqual(viewport * 0.5 + 1);
  expect(viewport - maxPalette - (await widthOf(panel(page)))).toBeGreaterThanOrEqual(360);

  await paletteHandle(page).dblclick();
  await expect.poll(() => widthOf(palette(page))).toBe(startPalette);

  await dragHandle(page, panelHandle(page), -80);
  await expect.poll(() => widthOf(panel(page))).toBeGreaterThan(startPanel + 40);
  await dragHandle(page, panelHandle(page), 400);
  await expect.poll(() => widthOf(panel(page))).toBe(startPanel);
  await dragHandle(page, panelHandle(page), -2000);
  const maxPanel = await widthOf(panel(page));
  expect(maxPanel).toBeLessThanOrEqual(viewport * 0.5 + 1);
  expect(viewport - (await widthOf(palette(page))) - maxPanel).toBeGreaterThanOrEqual(360);
  await panelHandle(page).dblclick();
  await expect.poll(() => widthOf(panel(page))).toBe(startPanel);
  expect(widened).toBeGreaterThan(startPalette);
});

test("the keyboard resizes a focused handle by 16px, or 64px with Shift, and stays in range", async () => {
  const { page } = await openCanvas(ordersFolder());
  const start = await widthOf(palette(page));
  await paletteHandle(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => widthOf(palette(page))).toBe(start + 16);
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => widthOf(palette(page))).toBe(start + 80);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => widthOf(palette(page))).toBe(start + 64);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(() => widthOf(palette(page))).toBe(start);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => widthOf(palette(page))).toBe(start);
  expect(await paletteHandle(page).getAttribute("aria-valuenow")).toBe(String(start));

  const panelStart = await widthOf(panel(page));
  await panelHandle(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => widthOf(panel(page))).toBe(panelStart + 16);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => widthOf(panel(page))).toBe(panelStart);
});

test("each width is kept in localStorage and restored on the next load", async () => {
  const { page, url } = await openCanvas(ordersFolder());
  await paletteHandle(page).focus();
  for (let count = 0; count < 5; count++) await page.keyboard.press("ArrowRight");
  await panelHandle(page).focus();
  for (let count = 0; count < 4; count++) await page.keyboard.press("ArrowLeft");
  const paletteWidth = await widthOf(palette(page));
  const panelWidth = await widthOf(panel(page));
  expect(await stored(page)).toEqual({ palette: String(paletteWidth), panel: String(panelWidth) });

  await page.goto(url);
  await drawingFitted(page);
  await expect.poll(() => widthOf(palette(page))).toBe(paletteWidth);
  await expect.poll(() => widthOf(panel(page))).toBe(panelWidth);
});
