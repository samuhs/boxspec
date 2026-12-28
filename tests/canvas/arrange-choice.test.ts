/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { openCanvas } from "./canvas.js";

const system = (id: string) => ({ id, type: "system", name: id });
const layout = { shop: { x: 0, y: 0 }, stock: { x: 9000, y: 0, fillColor: "#ffeecc" }, mail: { x: 0, y: 7000 } };
const diagram = {
  formatVersion: 1,
  name: "Test",
  elements: [system("shop"), system("stock"), system("mail")],
  relations: [{ id: "asks", from: "shop", to: "stock", protocol: "HTTP" }],
  layout,
};

test("Arrange in the View menu brings the boxes together and into view, and Undo brings the places back", async () => {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const saved = () => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).layout;

  await page.getByRole("menubar").getByRole("menuitem", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Arrange", exact: true }).click();
  await expect.poll(() => Math.max(...Object.values<{ x: number; y: number }>(saved()).flatMap(({ x, y }) => [x, y])), { timeout: 5000 }).toBeLessThan(2000);
  expect(saved().stock.fillColor).toBe("#ffeecc");
  const widthOf = async () => (await page.locator('.react-flow__node[data-id="shop"]').boundingBox())!.width;
  await expect.poll(widthOf, { timeout: 5000 }).toBeGreaterThan(150);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(saved, { timeout: 5000 }).toEqual(layout);
});
