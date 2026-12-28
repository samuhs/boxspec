import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, filesIn, ordersExample, ordersFolder, readInRepo, tempFolder, writeDiagram } from "../cli.js";
import { drawingFitted, openCanvas, openCopies, openDecisions, serveCanvas } from "./canvas.js";

test("open shows the systems, items, relations, statuses and open decisions of the example", async () => {
  const { page } = await openCanvas(ordersFolder());
  await page.getByRole("heading", { name: "Orders and stock" }).waitFor();

  const box = (name: string) => page.getByRole("group", { name, exact: true });
  expect(await box("System orders-api, build, project Loja").innerText()).toMatch(/^orders-api\s+build\s+api\s*FastAPI\s+Loja$/);
  expect(await box("System stock-api, change, project Estoque").innerText()).toMatch(/^stock-api\s+change\s+api\s*Go\s+Estoque$/);
  // An item shows its status only when it is not the one of its system.
  expect(await box("Endpoint POST /orders of orders-api, build").innerText()).toMatch(/^POST \/orders\s+endpoint/);
  expect(await box("Endpoint POST /orders of orders-api, build").innerText()).not.toContain("build");
  expect(await box("Endpoint GET /stock/{sku} of stock-api, build").innerText()).toContain("build");
  expect(await box("Component OrderService of orders-api, build").innerText()).toMatch(
    /^OrderService\s+domain service component\s*valida estoque/,
  );
  expect(await box("Component StockCounter of stock-api, change").innerText()).toMatch(/^StockCounter\s+component\s*soma/);
  expect(await box("Database stock-db of stock-api, existing").innerText()).toMatch(/existing[^]*MySQL/);

  expect(await page.getByRole("group", { name: /^Relation from / }).count()).toBe(7);
  await box("Relation from orders-api OrderService to stock-api GET /stock/{sku}").waitFor();
  await box("Relation from stock-api to orders-api").waitFor();

  await page.getByRole("button", { name: "4 open decisions" }).waitFor();
  await openDecisions(page);
  expect(await page.getByRole("list", { name: "Open decisions" }).getByRole("listitem").allInnerTexts()).toEqual([
    "orders-api GET /orders/{order_id}: error responses not defined",
    "stock-api -> orders-api: destination endpoint not defined",
    "stock-api -> orders-api: failure behavior not defined",
    "Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?",
  ]);
});

test("a kind that does not fit in the box can be read in full", async () => {
  const folder = tempFolder();
  const kind = "consolidador noturno de saldos de estoque das lojas físicas e do canal web";
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [{ id: "a", type: "system", name: "a", kind, stack: "Go" }] });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.getByRole("group", { name: "System a, build", exact: true }).getByTitle(`${kind}, Go`, { exact: true }).waitFor();
});

test("each copy button gives the same text as the export", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const copied: Record<string, string> = {};
  await openCopies(page);
  for (const button of await page.getByRole("button", { name: /^Copy / }).all()) {
    const name = (await button.innerText()).replace("Copy ", "");
    await button.click();
    await page.getByRole("status").getByText(`Copied ${name}.`, { exact: true }).waitFor();
    copied[name] = await page.evaluate("navigator.clipboard.readText()");
  }

  const exported = filesIn(join(ordersExample, "export"));
  expect(copied).toEqual({
    "orders-api": exported["systems/orders-api.md"],
    "stock-api": exported["systems/stock-api.md"],
    overview: exported["overview.md"],
    integration: exported["integration.md"],
  });
});

test("without clipboard permission, the text is shown selected", async () => {
  const { page } = await openCanvas(ordersFolder());
  await openCopies(page);
  await page.getByRole("button", { name: "Copy integration" }).click();
  const dialog = page.getByRole("dialog", { name: "Copy integration" });
  await dialog.waitFor();
  const selected = await page.evaluate(
    "document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)",
  );
  expect(selected).toBe(readInRepo("examples/orders/export/integration.md"));

  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
});

test("the text shown for a manual copy also keeps the author's line breaks", async () => {
  const folder = tempFolder();
  const elements = [{ id: "a", type: "system", name: "api", notes: ["one\r\ntwo"] }];
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements });
  boxspec(folder, "export", "test.boxspec.json");
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await openCopies(page);
  await page.getByRole("button", { name: "Copy api" }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("ControlOrMeta+c");
  await page.context().grantPermissions(["clipboard-read"]);
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe(filesIn(join(folder, "export"))["systems/api.md"]);
});

test("a system with the name of another text has a button that can be told apart", async () => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [{ id: "a", type: "system", name: "Overview" }] });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const buttons = page.getByRole("button", { name: /^Copy / });
  await openCopies(page);
  await buttons.first().waitFor();
  expect(await buttons.allInnerTexts()).toEqual(["Copy systems/overview", "Copy overview"]);
});

test("open creates an empty diagram when the file does not exist", async () => {
  const folder = tempFolder();
  const { page } = await openCanvas(folder, "loja.boxspec.json");
  await page.getByRole("heading", { name: "loja", exact: true }).waitFor();
  await page.getByText("This diagram is empty.").waitFor();
  expect(filesIn(folder)).toEqual({
    "loja.boxspec.json": '{\n  "formatVersion": 1,\n  "name": "loja",\n  "elements": []\n}\n',
  });
  expect(boxspec(folder, "validate", "loja.boxspec.json")).toMatchObject({ status: 0 });
});

test("open creates nothing when the folder does not exist", () => {
  const folder = tempFolder();
  expect(boxspec(folder, "open", join("missing", "loja.boxspec.json"))).toEqual({
    status: 1,
    stdout: "",
    stderr: `Cannot create ${join("missing", "loja.boxspec.json")}: the folder does not exist. Create it, or check the path.\n`,
  });
  expect(boxspec(folder, "open", ".")).toEqual({
    status: 1,
    stdout: "",
    stderr: "Cannot read .: it is a folder. Pass the path of a file.\n",
  });
  expect(readdirSync(folder)).toEqual([]);
});

test.skipIf(process.platform === "win32")("a new diagram is valid whatever its file name", async () => {
  const folder = tempFolder();
  const { page } = await openCanvas(folder, "minha\nloja.boxspec.json");
  await page.getByRole("heading", { name: "minha loja", exact: true }).waitFor();
});

test("a diagram with errors shows them with line and fix, and cannot be edited", async () => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [{ id: "s", type: "system" }], extra: 1 });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await page.getByRole("heading", { name: "test.boxspec.json has 2 errors" }).waitFor();
  expect(await page.getByRole("listitem").allInnerTexts()).toEqual([
    expect.stringMatching(/^Line 5, column 5\s+elements\[0\]\.name\s+Required field is missing\. Add "name" as text\.$/),
    expect.stringMatching(/^Line 10, column 12\s+extra\s+Unknown field\. Remove it or use one of: /),
  ]);
  // Neither the drawing nor its texts, until the file is right.
  expect(await page.getByRole("group").count()).toBe(0);
  expect(await page.getByRole("button").allInnerTexts()).toEqual(["Check again"]);

  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [{ id: "s", type: "system", name: "api" }] });
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByRole("group", { name: "System api, build" }).waitFor();
});

test("opening does not change the file", async () => {
  const folder = ordersFolder();
  const path = join(folder, "orders.boxspec.json");
  const { layout, ...withoutPositions } = JSON.parse(readFileSync(path, "utf8"));
  writeDiagram(folder, withoutPositions, "orders.boxspec.json");
  const before = { content: readFileSync(path), modified: statSync(path).mtimeMs };
  const { page, stop } = await openCanvas(folder);
  await page.getByRole("group", { name: "System orders-api, build, project Loja" }).waitFor();
  await stop();
  expect({ content: readFileSync(path), modified: statSync(path).mtimeMs }).toEqual(before);
  expect(readdirSync(folder)).toEqual(["orders.boxspec.json"]);
});

test("boxes without a position never overlap and open always in the same place", async () => {
  const systems = Array.from({ length: 9 }, (_, index) => ({
    id: `s${index}`,
    type: "system",
    name: `system ${index} ${"with a long name ".repeat(index % 4)}`,
    items: Array.from({ length: (index * 3) % 7 }, (_, item) => ({
      id: `s${index}-${item}`,
      type: "component",
      name: `Part ${item}`,
    })),
  }));
  const queues = ["q0", "q1"].map((id) => ({ id, type: "queue", name: id }));
  const link = (from: string, to: string) => ({ id: `${from}-${to}`, from, to });
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    elements: [...systems, ...queues],
    // With a circle, and a system that nothing reaches.
    relations: [link("s0", "s1"), link("s1", "s2"), link("s2", "s0"), link("s1", "q0"), link("q0", "s3"), link("s0", "s4")],
    // A position of the author, and two that are not positions.
    layout: { s5: { x: 300, y: 200 }, s6: { x: "left", y: 0 }, s7: null },
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const measure = async () => {
    const boxes = page.getByRole("group", { name: /^(System|Shared queue) / });
    await boxes.first().waitFor();
    return Promise.all((await boxes.all()).map(async (box) => (await box.boundingBox())!));
  };
  const boxes = await measure();
  expect(boxes).toHaveLength(11);
  const overlaps = boxes.flatMap((a, index) =>
    boxes
      .slice(index + 1)
      .filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height),
  );
  expect(overlaps).toEqual([]);
  await page.reload();
  await drawingFitted(page);
  expect(await measure()).toEqual(boxes);
});

test("the author's positions are kept", async () => {
  const folder = tempFolder();
  const system = (id: string) => ({ id, type: "system", name: id });
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    elements: [system("right"), system("left"), system("below")],
    relations: [{ id: "r", from: "right", to: "left" }],
    layout: { right: { x: 600, y: 100 }, left: { x: 0, y: 0 } },
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const place = async (name: string) => (await page.getByRole("group", { name: `System ${name}, build` }).boundingBox())!;
  const [left, right, below] = [await place("left"), await place("right"), await place("below")];
  const scale = (right.x - left.x) / 600;
  expect(right.y - left.y).toBeCloseTo(100 * scale, 0);
  // The one without a place is over none of them.
  for (const { x, y, width, height } of [left, right]) {
    expect(below.x >= x + width || below.x + below.width <= x || below.y >= y + height || below.y + below.height <= y).toBe(true);
  }
});

test("every relation has an arrow of its own", async () => {
  const folder = tempFolder();
  const system = (id: string, y: number) => ({
    element: { id, type: "system", name: id, items: [{ id: `${id}-item`, type: "component", name: "Part" }] },
    position: { x: 0, y },
  });
  const [top, bottom] = [system("top", 0), system("bottom", 400)];
  const pairs = [
    ["queue", "queue"],
    ["top", "top"],
    ["top", "top"],
    ["top-item", "top-item"],
    ["top-item", "top-item"],
    ...Array.from({ length: 9 }, () => ["top", "bottom"]),
  ];
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    elements: [top.element, bottom.element, { id: "queue", type: "queue", name: "queue" }],
    relations: pairs.map(([from, to], index) => ({ id: `r${index}`, from, to })),
    layout: { top: top.position, bottom: bottom.position },
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const arrows = page.getByRole("group", { name: /^Relation from / });
  await arrows.first().waitFor();
  const boxes = await Promise.all((await arrows.all()).map((arrow) => arrow.boundingBox()));
  expect(boxes).toHaveLength(pairs.length);
  expect(new Set(boxes.map((box) => JSON.stringify(box))).size).toBe(pairs.length);
  const queue = (await page.getByRole("group", { name: "Shared queue queue, build" }).boundingBox())!;
  // More than the head of an arrow, whatever the zoom.
  expect(boxes[0]!.width / queue.height).toBeGreaterThan(0.12);
});

test("Ctrl+C stops the server with code 0", async () => {
  const { url, stop } = await openCanvas(ordersFolder());
  expect(await stop()).toBe(0);
  await expect(fetch(url)).rejects.toThrow();
});

/** The command that opens a browser in each system, replaced by a script that records what it receives. */
const isWindows = process.platform === "win32";
const opener = process.platform === "darwin" ? "open" : "xdg-open";

test.skipIf(isWindows)("the browser opens with the address shown in the terminal", async () => {
  const commands = tempFolder();
  const record = join(commands, "received");
  writeFileSync(join(commands, opener), `#!/bin/sh\nprintf '%s|' "$#" "$@" > "${record}.new"\nmv "${record}.new" "${record}"\n`, {
    mode: 0o755,
  });
  const { url, output } = await serveCanvas(ordersFolder(), undefined, {
    BROWSER: "",
    PATH: `${commands}${delimiter}${process.env.PATH}`,
  });
  await expect.poll(() => existsSync(record)).toBe(true);
  expect(readFileSync(record, "utf8")).toBe(`1|${url}|`);
  expect(output).toEqual({ stdout: `orders.boxspec.json is open at ${url}\nPress Ctrl+C to stop.\n`, stderr: "" });
});

test.skipIf(isWindows).each([
  ["is missing", undefined],
  ["fails", "#!/bin/sh\nexit 3\n"],
])("open goes on when the command that opens the browser %s", async (_, script) => {
  const commands = tempFolder();
  if (script) writeFileSync(join(commands, opener), script, { mode: 0o755 });
  const { url, output, stop } = await serveCanvas(ordersFolder(), undefined, { BROWSER: "", PATH: commands });
  await expect.poll(() => output.stderr).toBe("The browser did not open. Open the address above in it.\n");
  expect((await fetch(url)).status).toBe(200);
  expect(await stop()).toBe(0);
});
