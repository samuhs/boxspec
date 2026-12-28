import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { openCanvas } from "./canvas.js";

// The author looks at the page while another program, such as an agent, changes the file.

const system = (id: string, more: object = {}) => ({ id, type: "system", name: id, ...more });
const box = (page: Page, name: string) => page.getByRole("group", { name: `System ${name}, build`, exact: true });

function start(...elements: object[]) {
  const folder = tempFolder();
  const write = (...now: object[]) => writeDiagram(folder, { formatVersion: 1, name: "Shop", elements: now });
  write(...elements);
  const path = join(folder, "test.boxspec.json");
  return { folder, write, path, read: () => JSON.parse(readFileSync(path, "utf8")) };
}

const isInWindow = async (page: Page, name: string) => {
  const { x, y, width, height } = (await box(page, name).boundingBox())!;
  const size = page.viewportSize()!;
  return x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height;
};

test("boxes that arrive in the file are drawn, marked, brought into view, and undone", async () => {
  const { folder, write, read } = start();
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.getByText("This diagram is empty.").waitFor();
  const names = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
  write(system("one"));
  await box(page, "one").waitFor();
  await page.getByRole("status").getByText("Changed outside this page: 1 new.").waitFor();
  expect(await box(page, "one").getAttribute("class")).toContain("arrived");

  write(...names.map((name) => system(name)));
  await box(page, "eight").waitFor();
  await expect.poll(() => Promise.all(names.map((name) => isInWindow(page, name)))).toEqual(names.map(() => true));
  // The mark goes away by itself.
  await expect.poll(() => page.locator(".arrived").count(), { timeout: 8_000 }).toBe(0);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await box(page, "eight").waitFor({ state: "detached" });
  expect(read().elements).toHaveLength(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await box(page, "eight").waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("with one box after the other, each one is marked for its time, and the view follows after the author adds one too", async () => {
  const { folder, write, read } = start(system("one"));
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.getByRole("textbox", { name: "Quick text for the drawing" }).focus();
  await page.keyboard.type("mine: Go");
  await page.keyboard.press("Enter");
  await expect.poll(() => read().elements).toHaveLength(2);
  const mine = read().elements;
  write(...mine, system("two"));
  await box(page, "two").waitFor();
  const names = ["three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  write(...mine, system("two"), ...names.map((name) => system(name)));
  await box(page, "ten").waitFor();
  expect(await box(page, "two").getAttribute("class")).toContain("arrived");
  await expect.poll(() => Promise.all(names.map((name) => isInWindow(page, name)))).toEqual(names.map(() => true));
});

test("the view stays where the author left it", async () => {
  const { folder, write } = start(system("one"));
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const view = () => page.locator(".react-flow__viewport").getAttribute("style");
  await page.mouse.move(640, 300);
  const before = await view();
  await page.mouse.wheel(0, 120);
  await expect.poll(view).not.toBe(before);
  const moved = await view();
  write(system("one"), system("two"), system("three"), system("four"), system("five"));
  await box(page, "five").waitFor();
  await page.waitForTimeout(300); // Nothing happens, so there is nothing to wait for.
  expect(await view()).toBe(moved);
});

test("what is being typed is not lost, and an error in the file is said until it is put right", async () => {
  const { folder, write, path, read } = start(system("one"));
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await box(page, "one").focus();
  const stack = page.getByRole("complementary").getByRole("textbox", { name: "Stack" });
  await stack.fill("Go");
  write(system("one", { repository: "one" }), system("two"));
  await box(page, "two").waitFor();
  expect(await stack.inputValue()).toBe("Go");
  await stack.press("Enter");
  await expect.poll(() => read().elements[0]).toEqual(system("one", { repository: "one", stack: "Go" }));

  const text = readFileSync(path);
  writeFileSync(path, "{");
  await page.getByRole("alert", { name: "The file was changed outside this page." }).waitFor();
  await box(page, "two").waitFor();
  writeFileSync(path, text);
  await page.getByRole("alert").waitFor({ state: "detached" });
});
