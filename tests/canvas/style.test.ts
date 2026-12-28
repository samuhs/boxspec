/// <reference lib="dom" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { breakFile, drawingFitted, newPage, openCanvas } from "./canvas.js";

const box = (page: Page, name: string | RegExp) => page.getByRole("group", { name, exact: true });
const style = (page: Page) => page.getByRole("group", { name: "Style", exact: true });
const swatch = (page: Page, name: string) => style(page).getByRole("button", { name, exact: true });
const details = (page: Page) => page.getByRole("region", { name: "Style details" });
const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textIn = (folder: string) => readFileSync(join(folder, "test.boxspec.json"), "utf8");
const layoutIn = (folder: string) => JSON.parse(textIn(folder)).layout;
const drawn = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"], .react-flow__edge[data-id="${id}"]`);

const items = [
  { id: "create", type: "endpoint", name: "POST /orders" },
  { id: "part", type: "component", name: "OrderService", status: "change" },
];
const diagram = {
  formatVersion: 1,
  name: "Test",
  projects: [{ id: "loja", name: "Loja" }],
  elements: [
    { id: "shop", type: "system", name: "shop", kind: "api", stack: "Go", project: "loja", items },
    { id: "stock", type: "system", name: "stock", status: "change" },
    { id: "rates", type: "database", name: "rates", status: "existing" },
  ],
  relations: [
    { id: "reads", from: "create", to: "rates", protocol: "SQL" },
    { id: "calls", from: "create", to: "part" },
  ],
  shapes: [{ id: "check", shape: "diamond", text: "tem estoque?" }],
  flows: [{ id: "starts", from: "create", to: "check", label: "sim" }],
};

async function openStyle(layout?: object, changes: object = {}) {
  const folder = tempFolder();
  writeDiagram(folder, { ...diagram, ...changes, ...(layout && { layout }) });
  const { page, url, stop } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page, url, stop };
}

/** Goes to it with the keyboard, which can also get to an arrow. */
async function select(page: Page, id: string) {
  await drawn(page, id).focus();
  await style(page).waitFor();
}

/** Of the first thing that a selector finds in a box or arrow, as "rgb(1, 2, 3)" or whatever else it is. */
const look = (page: Page, id: string, part: string, property: string): Promise<string> =>
  drawn(page, id).locator(part).first().evaluate((found, name) => getComputedStyle(found).getPropertyValue(name), property);

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)).join(", ")})`;

/** As WCAG counts it, for two colors of the page. */
function contrast(one: string, other: string): number {
  const [dark, light] = [one, other]
    .map((color) => {
      const [red, green, blue] = color.match(/[\d.]+/g)!.map((part) => {
        const value = Number(part) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    })
    .sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

const BLUE = { fillColor: "#dde8fc", lineColor: "#487cd4" };
/** Where each kind of thing shows its fill and its line. */
const KINDS: [id: string, part: string, fill: string | undefined, line: string][] = [
  ["shop", ".outline .body", "fill", "stroke"],
  ["create", ".item", "background-color", "border-top-color"],
  ["rates", ".outline .body", "fill", "stroke"],
  ["check", ".outline .body", "fill", "stroke"],
  ["loja", ".project-name", "background-color", "border-top-color"],
  ["reads", ".react-flow__edge-path", undefined, "stroke"],
  ["starts", ".react-flow__edge-path", undefined, "stroke"],
];

test.each(KINDS)("one click gives a color to %s, and another one takes it away", async (id, part, fill, line) => {
  const { folder, page } = await openStyle();
  const original = textIn(folder);
  const places = () => page.locator(".react-flow__node").evaluateAll((all) => all.map((node) => (node as HTMLElement).style.transform));
  const before = await places();
  await select(page, id);
  const [oldFill, oldLine] = [fill && (await look(page, id, part, fill)), await look(page, id, part, line)];
  expect(await swatch(page, "Default style").getAttribute("aria-pressed")).toBe("true");
  await swatch(page, "Blue").click();
  // Only the style, because a color is not a place.
  const wanted = fill ? BLUE : { lineColor: BLUE.lineColor };
  await expect.poll(() => layoutIn(folder)).toEqual({ [id]: wanted });
  expect(await swatch(page, "Blue").getAttribute("aria-pressed")).toBe("true");
  expect(await swatch(page, "Default style").getAttribute("aria-pressed")).toBe("false");
  if (fill) {
    expect(await look(page, id, part, fill)).toBe(rgb(BLUE.fillColor));
    expect(await look(page, id, part, line)).toBe(rgb(BLUE.lineColor));
  } else {
    await page.keyboard.press("F4");
    await box(page, "System stock, change").focus(); // A selected arrow has the color of the selection.
    await expect.poll(() => look(page, id, part, line)).toBe(rgb(BLUE.lineColor));
    expect(await look(page, id, ".arrow-head, .flow-head", "color")).toBe(rgb(BLUE.lineColor));
    await select(page, id);
  }
  expect(await places()).toEqual(before);

  await swatch(page, "Default style").click();
  await status(page, /back to the default style\.$/);
  expect(textIn(folder)).toBe(original);
  await box(page, "System stock, change").focus();
  if (fill) expect(await look(page, id, part, fill)).toBe(oldFill);
  else await expect.poll(() => look(page, id, part, line)).not.toBe(rgb(BLUE.lineColor));
  if (fill) expect(await look(page, id, part, line)).toBe(oldLine);
  await button(page, "Undo").click();
  await expect.poll(() => layoutIn(folder)).toEqual({ [id]: wanted });
  await button(page, "Undo").click();
  await expect.poll(() => textIn(folder)).toBe(original);
});

test("a color can be typed as hex or RGB, and is kept in one form", async () => {
  const { folder, page } = await openStyle({ shop: { x: 10, y: 20 } });
  await select(page, "shop");
  await button(page, "More styles").click();
  const fill = details(page).getByRole("textbox", { name: "Fill color", exact: true });
  for (const [typed, saved] of [["ABC", "#aabbcc"], ["#102030", "#102030"], ["rgb(10, 20, 30)", "#0a141e"], ["1,2,3", "#010203"]]) {
    await fill.fill(typed!);
    await page.keyboard.press("Enter");
    await expect.poll(() => layoutIn(folder)).toEqual({ shop: { x: 10, y: 20, fillColor: saved } });
    await expect.poll(() => fill.inputValue()).toBe(saved);
  }
  // Nothing in the field is the same as no color.
  await fill.fill("");
  await page.keyboard.press("Tab");
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { x: 10, y: 20 } });
});

test("a wrong color stays in its field with the reason, and nothing changes", async () => {
  const { folder, page } = await openStyle();
  const original = textIn(folder);
  await select(page, "shop");
  await button(page, "More styles").click();
  const line = details(page).getByRole("textbox", { name: "Line color", exact: true });
  await line.fill("red");
  await page.keyboard.press("Enter");
  await details(page).getByRole("alert").getByText('"red" is not a color. Use hex, such as #dde8fc, or RGB, such as 10, 20, 30.').waitFor();
  expect(await line.getAttribute("aria-invalid")).toBe("true");
  expect(textIn(folder)).toBe(original);

  // It can still be found when the other styles are closed.
  await button(page, "More styles").click();
  await button(page, "line color of system shop").click();
  await expect.poll(() => line.inputValue()).toBe("red");

  // It waits for the author, as any other field.
  await select(page, "stock");
  await button(page, "More styles").click();
  await button(page, "line color of system shop").click();
  await expect.poll(() => line.evaluate((field) => field === document.activeElement)).toBe(true);
  expect(await line.inputValue()).toBe("red");
  await button(page, "Discard Line color").click();
  expect(await line.inputValue()).toBe("");
  await line.fill("#fff8");
  await page.keyboard.press("Enter");
  await details(page).getByRole("alert").getByText("A color cannot be transparent.").waitFor();
  await page.keyboard.press("Escape");
  expect(await details(page).getByRole("alert").count()).toBe(0);
  // One that was refused gives way to a color that the author chooses instead.
  await line.fill("blue");
  await page.keyboard.press("Enter");
  await swatch(page, "Green").click();
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { fillColor: "#d2eedc", lineColor: "#398d55" } });
  expect(await line.inputValue()).toBe("#398d55");
});

/** What the browser does while the mouse moves in the picker. */
const dragIn = (picker: Locator, color: string) =>
  picker.evaluate((input: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, color);

test("dragging in the color picker shows each color, and saves only the last one", async () => {
  const { folder, page } = await openStyle();
  const original = textIn(folder);
  let saves = 0;
  page.on("request", (request) => request.method() === "POST" && saves++);
  await select(page, "shop");
  await button(page, "More styles").click();
  const picker = details(page).getByLabel("Pick fill color");
  const drag = (color: string) => dragIn(picker, color);
  for (let step = 0; step < 30; step++) await drag(`#0000${(100 + step).toString(16)}`);
  await expect.poll(() => look(page, "shop", ".outline .body", "fill")).toBe("rgb(0, 0, 129)");
  expect(textIn(folder)).toBe(original);
  expect(saves).toBe(0);
  await picker.evaluate((input) => input.dispatchEvent(new Event("change", { bubbles: true })));
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { fillColor: "#000081" } });
  expect(saves).toBe(1);
  // One step to undo, also with the keyboard still in the picker.
  await picker.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => textIn(folder)).toBe(original);
  await expect.poll(() => look(page, "shop", ".outline .body", "fill")).not.toBe("rgb(0, 0, 129)");
});

test("the line of a box and of an arrow can have another type and width", async () => {
  const { folder, page } = await openStyle();
  await select(page, "rates");
  await button(page, "More styles").click();
  // Dashed, because it exists already, but only while the author does not say anything else.
  const dashes = (id: string, part = ".outline .body") => look(page, id, part, "stroke-dasharray");
  expect(await dashes("rates")).toBe("6px, 4px");
  await button(page, "Solid").click();
  await expect.poll(() => layoutIn(folder)).toEqual({ rates: { lineType: "solid" } });
  expect(await dashes("rates")).toBe("none");
  await drawn(page, "rates").getByText("existing", { exact: true }).waitFor();
  await details(page).getByLabel("Line width").selectOption("4 px");
  await expect.poll(() => layoutIn(folder)).toEqual({ rates: { lineType: "solid", lineWidth: 4 } });
  expect(await look(page, "rates", ".outline .body", "stroke-width")).toBe("4px");
  // The one that is pressed goes back to none.
  await button(page, "Solid").click();
  await details(page).getByLabel("Line width").selectOption("default width");
  await expect.poll(() => layoutIn(folder)).toBeUndefined();
  expect(await dashes("rates")).toBe("6px, 4px");

  await select(page, "starts");
  await button(page, "Dotted").click();
  await details(page).getByLabel("Line width").selectOption("3 px");
  await expect.poll(() => layoutIn(folder)).toEqual({ starts: { lineType: "dotted", lineWidth: 3 } });
  expect(await dashes("starts", ".react-flow__edge-path")).toBe("0px, 7.5px");
  await select(page, "part");
  await button(page, "Dashed").click();
  await expect.poll(() => look(page, "part", ".item", "border-top-style")).toBe("dashed");
});

test("the style offers only what the drawing would show", async () => {
  const { page } = await openStyle();
  // Nothing is selected, and the diagram itself is not drawn.
  await page.getByRole("complementary", { name: "Fields of the diagram" }).waitFor();
  expect(await style(page).count()).toBe(0);
  await select(page, "reads");
  await button(page, "More styles").click();
  const names = () => details(page).locator("input:not([type=color])").evaluateAll((all) => all.map((field) => field.getAttribute("aria-label")));
  expect(await names()).toEqual(["Line color", "Text color"]);
  await select(page, "calls"); // Inside a system, nothing is written on it.
  await expect.poll(names).toEqual(["Line color"]);
  await select(page, "check");
  await expect.poll(names).toEqual(["Fill color", "Line color", "Text color"]);
  // The fields of the content are where they were, right after the row of colors.
  await button(page, "More styles").click();
  const panel = page.getByRole("complementary", { name: "Fields of shape tem estoque?" });
  await page.keyboard.press("Escape");
  await drawn(page, "check").focus();
  await page.keyboard.press("F4");
  await expect.poll(() => panel.getByLabel("Text", { exact: true }).evaluate((field) => field === document.activeElement)).toBe(true);
});

test("the style of a box goes to others with one click for each", async () => {
  const { folder, page } = await openStyle({ shop: { ...BLUE, x: 0, y: 0, lineType: "dotted", lineWidth: 3 }, stock: { x: 500, y: 0, textColor: "#112233" } });
  await select(page, "shop");
  await button(page, "Repeat a style on other boxes").click();
  await status(page, "Style of shop: choose each box or arrow that takes it.");
  await box(page, "System stock, change").click({ position: { x: 20, y: 12 } });
  await box(page, "Shared database rates, existing").click();
  await box(page, "Diamond tem estoque?").click();
  const own = { ...BLUE, lineType: "dotted", lineWidth: 3 };
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { x: 0, y: 0, ...own }, stock: { x: 500, y: 0, ...own }, rates: own, check: own });
  // Only the line goes to an arrow, with the keyboard as well.
  await drawn(page, "starts").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => layoutIn(folder).starts).toEqual({ lineColor: BLUE.lineColor, lineType: "dotted", lineWidth: 3 });
  await page.keyboard.press("Escape");
  await expect.poll(() => page.getByText("choose each box or arrow").count()).toBe(0);
  await button(page, "Undo").click();
  await expect.poll(() => layoutIn(folder).starts).toBeUndefined();
  expect(layoutIn(folder).check).toEqual(own);

  // Without a selection, the first click says where the style comes from. From a box without one, it is the default.
  await drawn(page, "create").focus();
  await page.keyboard.press("Escape");
  await button(page, "Repeat a style on other boxes").click();
  await status(page, "Choose the box or arrow that has the style to copy.");
  await box(page, "Endpoint POST /orders of shop, build").click();
  await status(page, "Style of POST /orders: choose each box or arrow that takes it.");
  await box(page, "System stock, change").click({ position: { x: 20, y: 12 } });
  await expect.poll(() => layoutIn(folder).stock).toEqual({ x: 500, y: 0 });
});

test("with the keyboard only, a box gets a color, any other one, and none", async () => {
  const { folder, page } = await openStyle();
  await box(page, "System stock, change").focus();
  await page.keyboard.press("F4"); // To the first field. The style is right before its part.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("More styles");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect.poll(() => layoutIn(folder)).toEqual({ stock: { fillColor: "#d2eedc", lineColor: "#398d55" } });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect.poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("Dark blue");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect.poll(() => layoutIn(folder)).toEqual({ stock: { fillColor: "#2d3137", lineColor: "#757e8e" } });
  await swatch(page, "Default style").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => layoutIn(folder)).toBeUndefined();
  await page.keyboard.press("F4");
  await expect.poll(() => box(page, "System stock, change").evaluate((node) => node === document.activeElement)).toBe(true);
});

const FILLS = ["#ffffff", "#dde8fc", "#487cd4", "#777777", "#8a8a8a", "#ff0000", "#17305a", "#000000"];

test.each(["light", "dark"] as const)("what is written in a box can be read on any fill, in %s mode", async (colorScheme) => {
  const folder = tempFolder();
  const statuses = ["build", "change", "existing"];
  const elements = FILLS.flatMap((_, index) =>
    statuses.map((state) => ({ id: `${state}${index}`, type: "system", name: `${state}${index}`, kind: "worker", stack: "Go", status: state })),
  );
  const layout = Object.fromEntries(
    FILLS.flatMap((fillColor, index) => statuses.map((state, row) => [`${state}${index}`, { x: index * 300, y: row * 120, fillColor }])),
  );
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements, layout });
  const { url } = await openCanvas(folder, "test.boxspec.json");
  const page = await newPage({ colorScheme });
  await page.goto(url);
  await drawingFitted(page);
  for (const [index, fill] of FILLS.entries()) {
    for (const state of statuses) {
      const id = `${state}${index}`;
      expect(await look(page, id, ".outline .body", "fill")).toBe(rgb(fill)); // The same in both modes.
      for (const part of [".name", ".kind", ".summary", ".shape-icon"]) {
        expect(contrast(await look(page, id, part, "color"), rgb(fill)), `${part} on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
      await drawn(page, id).getByText(state, { exact: true }).waitFor();
      const [ink, behind] = [await look(page, id, ".status", "color"), await look(page, id, ".status", "background-color")];
      expect(contrast(ink, behind), `${state} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("a text that the author chose stays, with a warning if it is hard to read", async () => {
  const { folder, page } = await openStyle({ shop: { fillColor: "#ffffff" } });
  await select(page, "shop");
  await button(page, "More styles").click();
  const text = details(page).getByRole("textbox", { name: "Text color", exact: true });
  await text.fill("#eeeeee");
  await page.keyboard.press("Enter");
  await details(page).getByText("This text is hard to read on this fill.").waitFor();
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { fillColor: "#ffffff", textColor: "#eeeeee" } });
  expect(await look(page, "shop", ".name", "color")).toBe("rgb(238, 238, 238)");
  // A ready pair can always be read, so it takes the text back.
  await button(page, "Dark blue").click();
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { fillColor: "#17305a", lineColor: "#487cd4" } });
  expect(await details(page).getByText("hard to read").count()).toBe(0);
});

test("the items of a system with a color keep their own look", async () => {
  const layout = { shop: { fillColor: "#17305a" } };
  const [plain, colored] = [await openStyle(), await openStyle(layout)];
  for (const property of ["background-color", "border-top-color", "color"]) {
    expect(await look(colored.page, "create", ".item", property)).toBe(await look(plain.page, "create", ".item", property));
  }
  // The arrow between two of them is over the fill, so it takes a color that shows there.
  const arrow = await look(colored.page, "calls", ".react-flow__edge-path", "stroke");
  expect(contrast(arrow, rgb("#17305a"))).toBeGreaterThanOrEqual(4.5);
});

test("the tag of a project has the color of its frame", async () => {
  const { page } = await openStyle({ loja: BLUE });
  expect(await look(page, "shop", ".project-color", "background-color")).toBe(rgb(BLUE.lineColor));
});

test("a style written wrong in the file is drawn as none, and never gets to the page", async () => {
  const wrong = { fillColor: "url(https://example.com/x)", lineColor: "red; background: blue", textColor: 7, lineType: "wavy", lineWidth: "9px" };
  const ids = ["shop", "create", "rates", "check", "loja", "reads", "starts"];
  const requests: string[] = [];
  const [plain, broken] = [await openStyle(), await openStyle(Object.fromEntries(ids.map((id) => [id, wrong])))];
  broken.page.on("request", (request) => requests.push(request.url()));
  await broken.page.reload();
  await drawingFitted(broken.page);
  const html = (page: Page) => page.locator(".react-flow__renderer").evaluate((all) => all.outerHTML);
  expect(await html(broken.page)).toBe(await html(plain.page));
  expect(requests.filter((url) => url.includes("example.com"))).toEqual([]);
  // The way back also cleans the file.
  await select(broken.page, "shop");
  await swatch(broken.page, "Default style").click();
  await expect.poll(() => layoutIn(broken.folder).shop).toBeUndefined();
});

test("an element that only has a style can still be moved, collapsed and removed", async () => {
  const { folder, page } = await openStyle();
  await select(page, "shop");
  await swatch(page, "Blue").click();
  await drawn(page, "shop").focus();
  await page.keyboard.press("Space");
  await expect.poll(() => layoutIn(folder).shop).toMatchObject({ ...BLUE, collapsed: true, x: expect.any(Number) });
  await select(page, "reads");
  await swatch(page, "Red").click();
  await expect.poll(() => layoutIn(folder).reads).toEqual({ lineColor: "#d64e5c" });
  await drawn(page, "reads").focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => layoutIn(folder).reads).toBeUndefined();
  await drawn(page, "shop").focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => layoutIn(folder).shop).toBeUndefined();
  await button(page, "Undo removal").click();
  await expect.poll(() => layoutIn(folder).shop).toMatchObject(BLUE);
});

test("a color that did not get to the file, because it changed outside, can be copied", async () => {
  const { folder, page } = await openStyle();
  await select(page, "shop");
  await button(page, "More styles").click();
  const whole = textIn(folder);
  const putBack = breakFile(folder, "test.boxspec.json");
  await details(page).getByRole("textbox", { name: "Fill color", exact: true }).fill("#123456");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("Changed the style of system shop: fillColor #123456.").waitFor();
  const outside = { ...JSON.parse(whole), layout: { shop: { fillColor: "#ffffff" } } }; // Of the same thing.
  putBack(JSON.stringify(outside));
  await button(page, "Reload").click();
  await page.getByText("Changed the style of system shop: fillColor #123456.").waitFor();
  expect(layoutIn(folder)).toEqual(outside.layout);
});

test("what is selected can be seen over a fill of the color of the selection", async () => {
  const accent = "#17664c";
  const { page } = await openStyle({ shop: { fillColor: accent }, create: { fillColor: accent } });
  await select(page, "create");
  // The line around it has the canvas at both sides.
  const around = await drawn(page, "create").evaluate((node) => {
    const { borderTopColor, borderTopWidth, boxShadow } = getComputedStyle(node, "::after");
    return { borderTopColor, borderTopWidth, boxShadow };
  });
  expect(around).toMatchObject({ borderTopColor: rgb(accent), borderTopWidth: "3px" });
  expect(around.boxShadow).toBe("rgb(243, 240, 234) 0px 0px 0px 2px, rgb(243, 240, 234) 0px 0px 0px 2px inset");
  // An arrow, which may be as blue and as thick as a selected one, has a wide line behind it.
  await select(page, "reads");
  await swatch(page, "Blue").click();
  expect(await look(page, "reads", ".arrow-glow", "stroke")).toBe(rgb(accent));
  expect(await look(page, "reads", ".arrow-glow", "display")).toBe("inline");
  await select(page, "calls");
  await expect.poll(() => look(page, "reads", ".arrow-glow", "display")).toBe("none");
  expect(await look(page, "calls", ".arrow-halo", "display")).toBe("inline");
  expect(await look(page, "calls", ".arrow-halo", "stroke")).toBe("rgb(243, 240, 234)");
});

test("undo in the middle of a choice takes back that choice, and one that was given up leaves nothing", async () => {
  const { folder, page } = await openStyle();
  const original = textIn(folder);
  await select(page, "shop");
  await button(page, "More styles").click();
  const picker = details(page).getByLabel("Pick fill color");
  // Back to where the picker started, and closed without a choice.
  const start = await picker.inputValue();
  await dragIn(picker, "#123456");
  await dragIn(picker, start);
  await select(page, "stock");
  await select(page, "shop");
  expect(await details(page).getByRole("textbox", { name: "Fill color", exact: true }).inputValue()).toBe("");
  expect(textIn(folder)).toBe(original);

  await swatch(page, "Green").click();
  await expect.poll(() => layoutIn(folder)?.shop.fillColor).toBe("#d2eedc");
  await dragIn(picker, "#123456");
  await picker.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => picker.inputValue()).toBe("#d2eedc");
  expect(layoutIn(folder).shop.fillColor).toBe("#d2eedc");
  expect(await details(page).getByRole("alert").count()).toBe(0);
});

test("the button undoes and redoes the same as the keys, with the picker still open", async () => {
  const { folder, page } = await openStyle();
  await select(page, "shop");
  await button(page, "More styles").click();
  await swatch(page, "Green").click();
  await status(page, /^Changed the style/);
  const green = layoutIn(folder);
  const picker = details(page).getByLabel("Pick fill color");
  const start = await picker.inputValue();
  await picker.click();
  // The keys go to the picker of the browser, once it is open. Only the click outside closes it, and ends the choice.
  await expect
    .poll(async () => {
      await page.keyboard.press("ArrowUp");
      return picker.inputValue();
    })
    .not.toBe(start);
  const chosen = await picker.inputValue();
  await button(page, "Undo").click();
  await status(page, "Undid the last change.");
  await expect.poll(() => picker.inputValue()).toBe(start);
  expect(layoutIn(folder)).toEqual(green);
  await button(page, "Redo").click();
  await status(page, "Redid the last undone change.");
  expect(layoutIn(folder).shop).toEqual({ ...green.shop, fillColor: chosen });
});

test("undoing a removal with the picker open takes back the removal, and keeps the color", async () => {
  const { folder, page } = await openStyle();
  await select(page, "check");
  await page.keyboard.press("Delete");
  await button(page, "Undo removal").waitFor();
  await select(page, "shop");
  await button(page, "More styles").click();
  await dragIn(details(page).getByLabel("Pick fill color"), "#123456");
  await button(page, "Undo removal").click();
  await drawn(page, "check").waitFor();
  expect(await details(page).getByLabel("Pick fill color").inputValue()).toBe("#123456");
  await select(page, "stock"); // The author goes on, which ends the choice.
  await expect.poll(() => layoutIn(folder)).toEqual({ shop: { fillColor: "#123456" } });
});

test("a refused color of a text that is not on the arrow any more can still be solved", async () => {
  const { page } = await openStyle();
  await select(page, "starts");
  await button(page, "More styles").click();
  await details(page).getByRole("textbox", { name: "Text color", exact: true }).fill("zzz");
  await page.keyboard.press("Enter");
  await details(page).getByRole("alert").waitFor();
  const panel = page.getByRole("complementary", { name: /^Fields of flow/ });
  await panel.getByLabel("Label", { exact: true }).fill("");
  await page.keyboard.press("Enter");
  await status(page, /^Cleared label/);
  await button(page, "Discard Text color").click();
  expect(await details(page).getByRole("textbox", { name: "Text color", exact: true }).count()).toBe(0);
});

test("a shape over another one with a color can be seen when it is selected", async () => {
  const shapes = [...diagram.shapes, { id: "area", shape: "rectangle", text: "area" }];
  const { page } = await openStyle({ area: { fillColor: "#2b5bd7" } }, { shapes });
  await select(page, "check");
  const ring = await drawn(page, "check").evaluate((node) => getComputedStyle(node, "::after").boxShadow);
  expect(ring).toContain("rgb(243, 240, 234) 0px 0px 0px 2px");
  expect(await drawn(page, "starts").locator(".arrow-halo").count()).toBe(1);
});

test("no style is repeated, or offered to be, while nothing can be saved", async () => {
  const { folder, page } = await openStyle({ shop: BLUE });
  await select(page, "shop");
  await button(page, "Repeat a style on other boxes").click();
  await status(page, /^Style of shop/);
  breakFile(folder, "test.boxspec.json");
  await box(page, "System stock, change").click({ position: { x: 20, y: 12 } });
  await button(page, "Reload").waitFor();
  expect(await page.getByText("choose each box or arrow").count()).toBe(0);
  expect(await button(page, "Repeat a style on other boxes").isDisabled()).toBe(true);
  expect(await swatch(page, "Blue").isDisabled()).toBe(true);
});
