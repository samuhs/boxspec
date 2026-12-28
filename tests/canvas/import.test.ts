import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { filesIn, tempFolder, writeDiagram } from "../cli.js";
import { call, drawingFitted, openCanvas, serveCanvas, tokenOf } from "./canvas.js";

const diagramOf = (name: string, system: string) => ({
  formatVersion: 1,
  name,
  elements: [{ id: "a", type: "system", name: system, stack: "Go" }],
});

/** "shop" and "bank", each in its folder, in the same one. */
function twoProjects(): string {
  const root = realpathSync(tempFolder());
  for (const [name, system] of [["shop", "shop-api"], ["bank", "bank-api"]] as const) {
    mkdirSync(join(root, name));
    writeDiagram(join(root, name), diagramOf(name, system), `${name}.boxspec.json`);
  }
  return root;
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Import a project" });
const entry = (page: Page, name: string, list = "Folder") =>
  dialog(page).getByRole("list", { name: list }).getByRole("button", { name });
const system = (page: Page, name: string) => page.getByRole("group", { name: `System ${name}, build`, exact: true });
const stack = (page: Page) => page.getByRole("complementary").getByRole("textbox", { name: "Stack" });
const read = (root: string, name: string) => JSON.parse(readFileSync(join(root, name, `${name}.boxspec.json`), "utf8"));

async function openImport(page: Page) {
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await dialog(page).getByRole("list", { name: "Folder" }).waitFor();
}

async function importBank(page: Page) {
  await openImport(page);
  await entry(page, "Folder above").click();
  await entry(page, "bank").click();
  await entry(page, "bank.boxspec.json").click();
  await system(page, "bank-api").waitFor();
  await drawingFitted(page);
}

test("another project is opened and edited in its own file, and Back returns to the first", async () => {
  const root = twoProjects();
  const { page } = await openCanvas(join(root, "shop"), "shop.boxspec.json");
  // Still in the field when the project changes.
  await system(page, "shop-api").focus();
  await stack(page).fill("Rust");
  await importBank(page);
  expect(read(root, "shop").elements[0].stack).toBe("Rust");
  expect(await page.title()).toBe("bank.boxspec.json - Open BoxSpec");

  await system(page, "bank-api").focus();
  await stack(page).fill("Python");
  await stack(page).press("Enter");
  await expect.poll(() => read(root, "bank").elements[0].stack).toBe("Python");
  expect(read(root, "shop").elements[0].stack).toBe("Rust");

  // The first one is among the last ones, and goes on with its history.
  await openImport(page);
  await entry(page, "shop.boxspec.json", "Recent").waitFor();
  await page.keyboard.press("Escape");
  await page.goBack();
  await system(page, "shop-api").waitFor();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => read(root, "shop").elements[0].stack).toBe("Go");
  expect(read(root, "bank").elements[0].stack).toBe("Python");
  expect(Object.keys(filesIn(root))).toEqual(["bank/bank.boxspec.json", "shop/shop.boxspec.json"]);
});

test("a page left open goes on with its own project, even if both files are the same", async () => {
  const root = twoProjects();
  const same = readFileSync(join(root, "shop", "shop.boxspec.json"));
  writeFileSync(join(root, "bank", "bank.boxspec.json"), same);
  const { page, url } = await openCanvas(join(root, "shop"), "shop.boxspec.json");
  const headers = { "X-Boxspec-Token": tokenOf(url) };
  const { revision } = JSON.parse((await call(url, { headers })).body);
  await openImport(page);
  await entry(page, "Folder above").click();
  await entry(page, "bank").click();
  await entry(page, "bank.boxspec.json").click();
  await expect.poll(() => page.title()).toBe("bank.boxspec.json - Open BoxSpec");

  const operations = [{ op: "set", target: { kind: "element", id: "a" }, field: "stack", value: "Zig" }];
  const body = JSON.stringify({ revision, operations });
  expect((await call(url, { path: "/api/operations", method: "POST", headers, body })).status).toBe(200);
  expect(read(root, "shop").elements[0].stack).toBe("Zig");
  expect(readFileSync(join(root, "bank", "bank.boxspec.json"))).toEqual(same);
});

test("a file with errors is refused with the reason, and the project stays open", async () => {
  const root = twoProjects();
  writeFileSync(join(root, "shop", "broken.boxspec.json"), "{\n  nope");
  writeFileSync(join(root, "shop", "notes.json"), "{}");
  mkdirSync(join(root, "shop", ".hidden"));
  const { page } = await openCanvas(join(root, "shop"), "shop.boxspec.json");
  await openImport(page);
  expect(await entry(page, "").locator("span").allInnerTexts()).toEqual([
    "Folder above",
    "broken.boxspec.json",
    "shop.boxspec.json\nOpen now",
  ]);
  expect(await entry(page, "shop.boxspec.json").isDisabled()).toBe(true);
  await entry(page, "broken.boxspec.json").click();
  await dialog(page).getByRole("alert").getByText("broken.boxspec.json was not opened, because it has errors. Line 2:").waitFor();
  await page.keyboard.press("Escape");
  await system(page, "shop-api").waitFor();
  expect(await page.title()).toBe("shop.boxspec.json - Open BoxSpec");

  // Gone after it was listed.
  await openImport(page);
  rmSync(join(root, "shop", "broken.boxspec.json"));
  await entry(page, "broken.boxspec.json").click();
  await dialog(page).getByRole("alert").getByText("it is not there any more.").waitFor();
});

test("what cannot be saved keeps the project open", async () => {
  const root = twoProjects();
  const { page } = await openCanvas(join(root, "shop"), "shop.boxspec.json");
  const line = page.getByRole("textbox", { name: /^Quick text/ });
  await line.fill("billing-api: Go");
  await openImport(page);
  await entry(page, "Folder above").click();
  await entry(page, "bank").click();
  await entry(page, "bank.boxspec.json").click();
  await dialog(page).getByRole("alert").getByText("This project has something that is not in its file.").waitFor();
  await page.keyboard.press("Escape");
  expect(await line.inputValue()).toBe("billing-api: Go");
  await system(page, "shop-api").waitFor();
});

test("the folders are given only with the token, and only diagrams can be opened", async () => {
  const root = twoProjects();
  writeFileSync(join(root, "secret.json"), "{}");
  symlinkSync(join(root, "nowhere"), join(root, "lost.boxspec.json"));
  mkdirSync(join(root, "folder.boxspec.json"));
  const before = filesIn(join(root, "bank"));
  const { url } = await serveCanvas(join(root, "shop"), "shop.boxspec.json");
  const token = { "X-Boxspec-Token": tokenOf(url) };
  const post = (path: string, body: unknown, headers: Record<string, string> = token) =>
    call(url, { path, method: "POST", headers, body: JSON.stringify(body) });
  const bank = join(root, "bank", "bank.boxspec.json");

  for (const [path, body] of [["/api/browse", { folder: root }], ["/api/open", { path: bank }]] as const) {
    const refused: Record<string, string>[] = [
      {},
      { "X-Boxspec-Token": "x" },
      { ...token, Origin: "http://example.com" },
      { ...token, Host: "example.com" },
    ];
    for (const headers of refused) {
      const answer = await post(path, body, headers);
      expect(answer.status, `${path} ${JSON.stringify(headers)}`).toBe(403);
      expect(answer.body).not.toContain("bank");
    }
    expect((await call(url, { path, headers: token })).status).toBe(405);
  }

  const listing = JSON.parse((await post("/api/browse", { folder: root })).body);
  expect(listing.files).toEqual([]);
  expect(listing.folders.map(({ name }: { name: string }) => name)).toEqual(["bank", "folder.boxspec.json", "shop"]);
  for (const folder of ["relative", "", 1, null, `${root}\0`]) {
    expect((await post("/api/browse", { folder })).status, String(folder)).toBe(400);
  }
  expect((await post("/api/browse", { folder: join(root, "none") })).status).toBe(422);

  for (const path of [join(root, "secret.json"), "bank.boxspec.json", 1, undefined, `${bank}\0`]) {
    expect((await post("/api/open", { path })).status, String(path)).toBe(400);
  }
  for (const name of ["lost.boxspec.json", "folder.boxspec.json"]) {
    expect((await post("/api/open", { path: join(root, name) })).status, name).toBe(422);
  }
  // The same diagram has one token, and it is not that of another one.
  const first = JSON.parse((await post("/api/open", { path: bank })).body).token;
  expect(JSON.parse((await post("/api/open", { path: bank })).body).token).toBe(first);
  expect(first).not.toBe(tokenOf(url));
  expect(filesIn(join(root, "bank"))).toEqual(before);
});
