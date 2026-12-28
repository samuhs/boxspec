import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { boxspec, defaultOrdersExport, filesIn, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { breakFile, openCanvas } from "./canvas.js";

const exportButton = (page: Page) => page.getByRole("button", { name: "Export", exact: true });
const result = (page: Page) => page.getByRole("region", { name: "Export" });
const exportIn = (folder: string) => filesIn(join(folder, "export"));

test("Export writes the same files as the command", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
  // In full, because the page does not say where the command was started.
  await result(page).getByText(join(realpathSync(folder), "export"), { exact: true }).waitFor();
  expect(exportIn(folder)).toEqual(defaultOrdersExport());
  expect(Object.keys(filesIn(folder)).filter((path) => !path.startsWith("export/"))).toEqual(["orders.boxspec.json"]);
});

test("leftover files are listed and kept", async () => {
  const folder = ordersFolder();
  mkdirSync(join(folder, "export", "systems"), { recursive: true });
  for (const name of ["billing.md", "old.md", "notes.txt"]) writeFileSync(join(folder, "export", "systems", name), "do autor");
  const { page } = await openCanvas(folder);
  await exportButton(page).click();
  const kept = result(page).getByRole("list", { name: "Files of an earlier export" });
  const warning = (path: string) =>
    `${path} is not part of this export and was kept as it was. Delete it if you no longer need it.`;
  await expect
    .poll(() => kept.getByRole("listitem").allInnerTexts())
    .toEqual(["export/systems/billing.md", "export/systems/old.md"].map(warning));
  expect(exportIn(folder)).toEqual({
    ...defaultOrdersExport(),
    "systems/billing.md": "do autor",
    "systems/old.md": "do autor",
    "systems/notes.txt": "do autor",
  });
});

test("an export folder of another diagram is refused with the same explanation as the command", async () => {
  const folder = ordersFolder();
  writeDiagram(folder, { formatVersion: 1, name: "First", elements: [{ id: "a", type: "system", name: "api" }] }, "first.boxspec.json");
  expect(boxspec(folder, "export", "first.boxspec.json").status).toBe(0);
  const before = filesIn(folder);
  const { stderr } = boxspec(folder, "export", "orders.boxspec.json");
  expect(stderr).toContain('export belongs to another diagram, "first.boxspec.json".');

  const { page } = await openCanvas(folder);
  await exportButton(page).click();
  await expect.poll(() => result(page).locator(".refusal").innerText()).toBe(stderr.trimEnd());
  expect(filesIn(folder)).toEqual(before);
});

test("an export is of the file as it is, and one with an error is not exported", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const path = join(folder, "orders.boxspec.json");
  const outside = readFileSync(path, "utf8").replace('"FastAPI"', '"Flask"');
  writeFileSync(path, outside);
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
  expect(exportIn(folder)["systems/orders-api.md"]).toContain("Flask");
  await box(page, ORDERS).getByText("Flask").waitFor();
  rmSync(join(folder, "export"), { recursive: true });

  const putBack = breakFile(folder);
  await exportButton(page).click();
  const conflict = page.getByRole("alert", { name: "The file was changed outside this page." });
  await conflict.waitFor();
  const why = "Nothing was exported. Solve the problem above, and export again.";
  await result(page).getByText(why).waitFor();
  // Nor with another click.
  await result(page).getByRole("button", { name: "Close export result" }).click();
  await exportButton(page).click();
  await result(page).getByText(why).waitFor();
  expect(Object.keys(filesIn(folder))).toEqual(["orders.boxspec.json"]);

  putBack();
  await conflict.waitFor({ state: "detached" });
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
  const other = tempFolder();
  writeFileSync(join(other, "orders.boxspec.json"), outside);
  boxspec(other, "export", "orders.boxspec.json");
  expect(exportIn(folder)).toEqual(exportIn(other));
});

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const ORDERS = "System orders-api, build, project Loja";

test("what was just typed is saved before the export, wherever the keyboard is", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  // A disk that takes its time.
  await page.route("**/api/operations", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await box(page, ORDERS).focus();
  const stack = page.getByRole("complementary").getByRole("textbox", { name: "Stack" });
  await stack.fill("Python, Litestar");
  // The click does not take the keyboard from the field, as in some browsers.
  await exportButton(page).dispatchEvent("click");
  await result(page).getByText("5 files written.").waitFor();
  expect(exportIn(folder)["systems/orders-api.md"]).toContain("Python, Litestar");

  await box(page, ORDERS).focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("sales-api");
  await exportButton(page).dispatchEvent("click");
  await expect.poll(() => exportIn(folder)["systems/sales-api.md"]).toContain("Python, Litestar");
  await result(page).getByText(/^export\/systems\/orders-api\.md is not part of this export/).waitFor();
  expect(await page.getByRole("textbox", { name: "New name" }).count()).toBe(0);
});

test("a line typed and not applied stays out of the export, and the page says so", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const line = page.getByRole("textbox", { name: /^Quick text/ });
  await line.fill("billing-api: Go");
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
  await result(page).getByText("The quick text that is typed was not applied, so it is not in these files. Apply it and export again to include it.").waitFor();
  expect(await line.inputValue()).toBe("billing-api: Go");
  expect(exportIn(folder)).toEqual(defaultOrdersExport());

  // Applied, it is one more change, and what was said about the files is over.
  await line.press("Enter");
  await result(page).waitFor({ state: "detached" });
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
  expect(await result(page).getByText("quick text").count()).toBe(0);
  expect(Object.keys(exportIn(folder))).toContain("systems/billing-api.md");
});

test("nothing is exported while something typed was not accepted or is not in the file", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const before = filesIn(folder);
  const refused = (reason: string) =>
    result(page).getByText(`Nothing was exported. ${reason}`, { exact: true }).waitFor();
  await box(page, ORDERS).focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("stock-api"); // Another system has this name.
  await exportButton(page).click();
  await refused("The name typed for orders-api was not saved. Solve that, and export again.");
  await page.getByRole("textbox", { name: "New name" }).press("Escape");

  const name = page.getByRole("complementary").getByRole("textbox", { name: "Name", exact: true });
  await name.fill("stock-api");
  await exportButton(page).click();
  await refused("What was typed in name of system orders-api was not saved. Solve that, and export again.");
  expect(filesIn(folder)).toEqual(before);

  // Left behind by a reload.
  await page.reload();
  await box(page, ORDERS).waitFor();
  const putBack = breakFile(folder);
  await box(page, ORDERS).focus();
  await page.keyboard.press("Delete");
  await page.getByRole("alert", { name: "The file was changed outside this page." }).waitFor();
  putBack(before["orders.boxspec.json"]!.replace("FastAPI", "Flask")); // Of what was removed.
  await page.getByRole("button", { name: "Reload" }).click();
  await page.getByRole("alert", { name: "This change is not in the file." }).waitFor();
  await exportButton(page).click();
  await refused("There are changes above that are not in the file. Do them again or discard them, and export again.");
  expect(Object.keys(filesIn(folder))).toEqual(Object.keys(before));
  await page.getByRole("button", { name: "Discard" }).click();
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
});

test("an export that the disk does not allow says why, and the page goes on working", async () => {
  const folder = ordersFolder();
  const target = join(folder, "export");
  const { page } = await openCanvas(folder);
  const refusal = result(page).locator(".refusal");
  const exported = async () => {
    await exportButton(page).click();
    return refusal.innerText();
  };
  writeFileSync(target, "do autor");
  expect(await exported()).toBe(
    "Cannot write export/boxspec-source.json: there is a file where a folder is needed. Move it or give it another name, and export again.",
  );
  expect(readFileSync(target, "utf8")).toBe("do autor");

  rmSync(target);
  mkdirSync(join(target, "overview.md"), { recursive: true });
  const FOLDER = "there is a folder with the name of this file. Move it or give it another name, and export again.";
  await expect.poll(exported).toBe(`Cannot write export/overview.md: ${FOLDER}\n\n3 files were written before that.`);

  if (process.getuid?.() !== 0) {
    rmSync(target, { recursive: true });
    mkdirSync(target, { mode: 0o555 });
    await expect
      .poll(exported)
      .toBe("Cannot write export/boxspec-source.json: the disk does not allow it. Check the permissions of the export folder.");
  }
  rmSync(target, { recursive: true });
  await box(page, ORDERS).focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("sales-api");
  await page.keyboard.press("Enter");
  await box(page, "System sales-api, build, project Loja").waitFor();
  await exportButton(page).click();
  await result(page).getByText("5 files written.").waitFor();
});

test("two clicks in a row export once, and a change made meanwhile waits for its turn", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  const calls: string[] = [];
  let finish = () => {};
  const isAllowed = new Promise<void>((resolve) => (finish = resolve));
  await page.route(/\/api\/(export|operations)$/, async (route) => {
    calls.push(new URL(route.request().url()).pathname);
    if (calls.length === 1) await isAllowed;
    await route.continue();
  });
  await exportButton(page).dblclick();
  await page.getByRole("status").getByText("Exporting\u2026").waitFor();
  await exportButton(page).click();
  await box(page, ORDERS).focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("sales-api");
  await page.keyboard.press("Enter");
  await box(page, "System sales-api, build, project Loja").waitFor();
  expect(calls).toEqual(["/api/export"]);
  finish();
  await expect.poll(() => readFileSync(join(folder, "orders.boxspec.json"), "utf8")).toContain('"sales-api"');
  expect(calls).toEqual(["/api/export", "/api/operations"]);
  // The files are of before that change, and the page says so.
  expect(exportIn(folder)).toEqual(defaultOrdersExport());
  await result(page).getByText("5 files written.").waitFor();
  await result(page).getByText("What changed after that is not in these files. Export again to include it.").waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("the result is announced, and is reached and closed with the keyboard", async () => {
  const { page } = await openCanvas(ordersFolder());
  const active = () => page.evaluate("document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent");
  const announced = page.getByRole("status").filter({ has: page.getByRole("region", { name: "Export" }) });
  await exportButton(page).focus();
  await page.keyboard.press("Enter");
  await announced.getByText("5 files written.").waitFor();
  expect(await active()).toBe("Export");
  await page.keyboard.press("Tab");
  expect(await active()).toBe("Close export result");
  await page.keyboard.press("Enter");
  await result(page).waitFor({ state: "detached" });
  expect(await active()).toBe("Export");
  await page.keyboard.press("Enter");
  await result(page).waitFor();
  await page.keyboard.press("Escape");
  await result(page).waitFor({ state: "detached" });
  expect(await active()).toBe("Export");
  // Also after a click on what it says, to copy the folder.
  await page.keyboard.press("Enter");
  await result(page).getByText("written.").click();
  await page.keyboard.press("Escape");
  await result(page).waitFor({ state: "detached" });
});

test("what is being typed when the export ends is said to be out of it", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  let finish = () => {};
  const isAllowed = new Promise<void>((resolve) => (finish = resolve));
  await page.route("**/api/export", async (route) => {
    await isAllowed;
    await route.continue();
  });
  await box(page, ORDERS).focus();
  await exportButton(page).click();
  await page.getByRole("complementary").getByRole("textbox", { name: "Stack" }).fill("Python, Litestar");
  finish();
  await result(page).getByText("What changed after that is not in these files. Export again to include it.").waitFor();
  expect(exportIn(folder)).toEqual(defaultOrdersExport());
});

test("an empty diagram has nothing to export, and a stopped server is said", async () => {
  const folder = tempFolder();
  const { page, stop } = await openCanvas(folder, "test.boxspec.json");
  await exportButton(page).click();
  await result(page).getByText("The diagram has no systems. Nothing was exported.").waitFor();
  expect(Object.keys(filesIn(folder))).toEqual(["test.boxspec.json"]);
  await stop();
  await exportButton(page).click();
  await result(page).getByText("Open BoxSpec is not running. Start it again in the terminal and open its new address.").waitFor();
});
