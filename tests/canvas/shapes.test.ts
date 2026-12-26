/// <reference lib="dom" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { boxspec, tempFolder, writeDiagram } from "../cli.js";
import { newPage, openCanvas, drawingFitted, openCopies } from "./canvas.js";

const box = (page: Page, name: string | RegExp) => page.getByRole("group", { name, exact: true });
const palette = (page: Page) => page.getByRole("region", { name: "Shapes" });
const shape = (page: Page, name: string) => palette(page).getByRole("button", { name, exact: true });
const text = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true }).and(page.locator("#new-name"));
const line = (page: Page, about: string | RegExp = /^Quick text/) => page.getByRole("textbox", { name: about });
const fieldsOf = (page: Page, what: string) => page.getByRole("complementary", { name: `Fields of ${what}` });
const fileIn = (folder: string) => join(folder, "test.boxspec.json");
const textIn = (folder: string) => readFileSync(fileIn(folder), "utf8");
const diagramIn = (folder: string) => JSON.parse(textIn(folder));
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

const API = "System orders-api, build";
const POST = "Endpoint POST /orders of orders-api, build";
const orders = {
  id: "orders",
  type: "system",
  name: "orders-api",
  items: [
    { id: "create", type: "endpoint", name: "POST /orders" },
    { id: "db", type: "database", name: "orders-db" },
  ],
};
const rates = { id: "rates", type: "database", name: "rates" };
const project = {
  formatVersion: 1,
  name: "Test",
  elements: [orders, rates],
  layout: { orders: { x: 0, y: 0 }, rates: { x: 0, y: 300 } },
};
const rectangle = (id: string, written = id) => ({ id, shape: "rectangle", text: written });
const flow = (from: string, to: string, label?: string) => ({ id: `${from}-${to}`, from, to, ...(label && { label }) });

async function openProject(diagram: object = project) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page, url, stop } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page, url, stop };
}

interface Place {
  x: number;
  y: number;
}

const middleOf = async (page: Page, id: string): Promise<Place> => {
  const { x, y, width, height } = (await node(page, id).boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
};

async function drag(page: Page, from: Place, to: Place) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

async function dropShape(page: Page, name: string, to: Place) {
  await shape(page, name).scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await shape(page, name).boundingBox())!;
  await drag(page, { x: x + width / 2, y: y + height / 2 }, to);
}

const LOGIC = `- Logic:
  1. valida estoque
  2. calcula o total
  3. grava o pedido
`;
const STEPS = ["valida estoque", "calcula o total", "grava o pedido"];

/** The three steps of the endpoint, in the file and in what the author copies. */
async function expectSteps(page: Page, folder: string) {
  await expect.poll(() => diagramIn(folder).shapes?.map((one: any) => one.text)).toEqual(STEPS);
  const { shapes, flows } = diagramIn(folder);
  const [a, b, c] = shapes.map(({ id }: any) => id);
  expect(flows.map(({ from, to }: any) => [from, to])).toEqual([["create", a], [a, b], [b, c]]);
  expect(boxspec(folder, "export", "test.boxspec.json").status).toBe(0);
  expect(readFileSync(join(folder, "export/systems/orders-api.md"), "utf8")).toContain(LOGIC);
}

test("three steps after an endpoint take four clicks and what is typed", async () => {
  const { folder, page } = await openProject();
  await box(page, POST).click();
  for (const step of STEPS) {
    await shape(page, "Rectangle").click();
    await page.keyboard.type(step);
    await page.keyboard.press("Enter");
  }
  await expectSteps(page, folder);

  // The same in what the author copies.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openCopies(page);
  await page.getByRole("button", { name: "Copy orders-api" }).click();
  await page.getByRole("status").getByText("Copied orders-api.", { exact: true }).waitFor();
  expect(await page.evaluate("navigator.clipboard.readText()")).toContain(LOGIC);
});

test("three steps after an endpoint are three lines with the keyboard", async () => {
  const { folder, page } = await openProject();
  await box(page, POST).focus();
  await page.keyboard.press("Enter");
  for (const step of STEPS) {
    await page.keyboard.type(`step ${step}`);
    await page.keyboard.press("Enter");
  }
  await expectSteps(page, folder);
  await line(page, "Quick text for shape grava o pedido").waitFor();
  // Back to where the logic starts, one step at a time.
  for (const about of ["shape calcula o total", "shape valida estoque", "endpoint POST /orders", "system orders-api"]) {
    await page.keyboard.press("Escape");
    await line(page, `Quick text for ${about}`).waitFor();
  }
});

test.each(["Rectangle", "Circle", "Triangle", "Diamond"])("%s can be dropped over a system, and is not an item", async (name) => {
  const { folder, page } = await openProject();
  const over = await middleOf(page, "create");
  await dropShape(page, name, over);
  await text(page).waitFor();
  await page.keyboard.type("tem estoque?");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("no depósito");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => diagramIn(folder).shapes)
    .toEqual([{ id: expect.any(String), shape: name.toLowerCase(), text: "tem estoque?\nno depósito" }]);
  const { elements, flows, layout, shapes } = diagramIn(folder);
  expect(elements).toEqual(project.elements);
  expect(flows).toBeUndefined();
  expect(layout).toEqual({ ...project.layout, [shapes[0].id]: { x: expect.any(Number), y: expect.any(Number) } });
  // On top of the system, where the mouse gets it.
  await page.mouse.click(over.x, over.y);
  await fieldsOf(page, "shape tem estoque?").waitFor();
  await box(page, `${name} tem estoque? no depósito`).waitFor();
});

test("the text of a shape is changed with F2, and Escape keeps the old one", async () => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a", "valida")] });
  await box(page, "Rectangle valida").focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("outro");
  await page.keyboard.press("Escape");
  await text(page).waitFor({ state: "detached" });
  expect(diagramIn(folder).shapes).toEqual([rectangle("a", "valida")]);
  await page.keyboard.press("F2");
  await page.keyboard.type("consulta");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).shapes).toEqual([rectangle("a", "consulta")]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => diagramIn(folder).shapes).toEqual([rectangle("a", "valida")]);

  // An empty one is refused, and says why.
  await page.keyboard.press("F2");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await page.locator("#new-name-problem").getByText(/\S/).waitFor();
  expect(diagramIn(folder).shapes).toEqual([rectangle("a", "valida")]);
});

test("a shape over a system can be moved and linked, and a system moves without it", async () => {
  const diagram = {
    ...project,
    shapes: [rectangle("a", "valida"), { id: "b", shape: "circle", text: "ok" }],
    layout: { ...project.layout, a: { x: 60, y: 66 }, b: { x: 500, y: 60 } },
  };
  const { folder, page } = await openProject(diagram);
  const over = await middleOf(page, "a");
  await drag(page, over, { x: over.x + 40, y: over.y + 60 });
  await expect.poll(() => diagramIn(folder).layout.a.y).toBeGreaterThan(100);
  const { layout, elements } = diagramIn(folder);
  expect(layout).toEqual({ ...diagram.layout, a: { x: expect.any(Number), y: expect.any(Number) } });
  expect(elements).toEqual(project.elements);

  const heading = (await box(page, API).boundingBox())!;
  await drag(page, { x: heading.x + 30, y: heading.y + 12 }, { x: heading.x + 30, y: heading.y - 48 });
  await expect.poll(() => diagramIn(folder).layout.orders.y).toBeLessThan(-20);
  expect(diagramIn(folder).layout).toMatchObject({ a: layout.a, b: diagram.layout.b });

  // With its dot, to another shape, and the other way round over the system.
  for (const [from, to] of [["a", "b"], ["b", "a"]] as const) {
    await node(page, from).hover();
    const dot = (await node(page, from).locator(".link-dot").boundingBox())!;
    await drag(page, { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 }, await middleOf(page, to));
    await expect.poll(() => diagramIn(folder).flows?.at(-1)).toMatchObject({ from, to });
  }
  expect(diagramIn(folder).relations).toBeUndefined();
  await fieldsOf(page, "flow ok -> valida").waitFor();
});

test("the tool that links makes a flow when an end is a shape, and a relation when none is", async () => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a", "valida")] });
  const pick = async (...names: string[]) => {
    await page.getByRole("button", { name: "Link two boxes" }).press("Enter");
    for (const name of names) {
      await box(page, name).focus();
      await page.keyboard.press("Enter");
    }
    // The new one takes the keyboard.
    await expect.poll(() => page.locator(".react-flow__edge:focus").count()).toBe(1);
  };
  await pick(POST, "Rectangle valida");
  await expect.poll(() => diagramIn(folder).flows).toEqual([flow("create", "a")]);
  await pick("Rectangle valida", "Shared database rates, build");
  await expect.poll(() => diagramIn(folder).flows).toEqual([flow("create", "a"), flow("a", "rates")]);
  await pick(POST, "Shared database rates, build");
  await expect.poll(() => diagramIn(folder).relations).toEqual([flow("create", "rates")]);
});

test("an item dropped on a shape that is over a system goes in the system", async () => {
  const diagram = { ...project, shapes: [rectangle("a")], layout: { ...project.layout, a: { x: 60, y: 66 } } };
  const { folder, page } = await openProject(diagram);
  await dropShape(page, "Component", await middleOf(page, "a"));
  await expect.poll(() => diagramIn(folder).elements[0].items.length).toBe(3);
  expect(diagramIn(folder).shapes).toEqual(diagram.shapes);
});

test("beside the outline of a shape, the mouse is at what is behind it", async () => {
  const round = { id: "a", shape: "circle", text: "ok" };
  const { page } = await openProject({ ...project, shapes: [round], layout: { ...project.layout, a: { x: 20, y: 66 } } });
  const { x, y } = (await node(page, "a").boundingBox())!;
  await page.mouse.click(x + 3, y + 3);
  await fieldsOf(page, "endpoint POST /orders").waitFor();
  const inside = await middleOf(page, "a");
  await page.mouse.click(inside.x, inside.y);
  await fieldsOf(page, "shape ok").waitFor();
});

const TEXTS = [
  "ok",
  "Valida o estoque de cada item do pedido, reserva o que existe e avisa quem comprou quando algum item fica para depois.",
  "para cada item:\n  se saldo < qtd:\n    falta += item\nresponde falta",
  "注文を検証する 🚚 e avisa",
  "https://exemplo.com/um/caminho/muito/comprido/sem/espacos/que/nao/cabe/em/uma/linha/da/forma",
];

test("the whole text is inside the outline of every shape", async () => {
  const forms = ["rectangle", "circle", "triangle", "diamond"];
  const shapes = forms.flatMap((form) => TEXTS.map((written, index) => ({ id: `${form}-${index}`, shape: form, text: written })));
  const { page } = await openProject({ formatVersion: 1, name: "Test", elements: [], shapes });
  const found = await page.evaluate(() =>
    [...document.querySelectorAll(".react-flow__node-shape")].map((one) => {
      const outline = one.querySelector<SVGGeometryElement>(".body")!;
      const toOutline = outline.getScreenCTM()!.inverse();
      const range = document.createRange();
      range.selectNodeContents(one.querySelector(".shape-text")!);
      const outside = [...range.getClientRects()]
        .flatMap(({ left, right, top, bottom }) => [
          [left, top],
          [right, top],
          [left, bottom],
          [right, bottom],
        ])
        .filter(([x, y]) => !outline.isPointInFill(new DOMPoint(x, y).matrixTransform(toOutline)));
      return { id: one.getAttribute("data-id"), outside, text: one.querySelector(".shape-text")!.textContent };
    }),
  );
  expect(found).toHaveLength(shapes.length);
  const letters = (written: string) => written.replace(/\s/g, "");
  for (const [index, { id, outside, text: drawn }] of found.entries()) {
    expect(outside, id!).toEqual([]);
    expect(letters(drawn!), id!).toBe(letters(shapes[index]!.text));
  }
});

test("flows start and end at the outline of the shapes", async () => {
  const forms = ["circle", "triangle", "diamond", "rectangle"];
  const shapes = forms.map((form) => ({ id: form, shape: form, text: form }));
  const places = [[0, 0], [300, 40], [80, 260], [420, 300]];
  const flows = forms.flatMap((from) => forms.filter((to) => to !== from).map((to) => flow(from, to)));
  const layout = Object.fromEntries(forms.map((form, index) => [form, { x: places[index]![0], y: places[index]![1] }]));
  const { page } = await openProject({ formatVersion: 1, name: "Test", elements: [], shapes, flows, layout });
  const distances = await page.evaluate((all) => {
    const onScreen = (one: SVGGeometryElement, at: number) => one.getPointAtLength(at).matrixTransform(one.getScreenCTM()!);
    return all.map(({ id, from, to }) => {
      const arrow = document.querySelector<SVGPathElement>(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`)!;
      const away = (shapeId: string, at: number) => {
        const outline = document.querySelector<SVGGeometryElement>(`[data-id="${shapeId}"] .body`)!;
        const tip = onScreen(arrow, at);
        const length = outline.getTotalLength();
        const all = Array.from({ length: 800 }, (_, index) => onScreen(outline, (length * index) / 800));
        return Math.min(...all.map(({ x, y }) => Math.hypot(x - tip.x, y - tip.y)));
      };
      return Math.max(away(from, 0), away(to, arrow.getTotalLength()));
    });
  }, flows);
  expect(distances).toHaveLength(12);
  expect(Math.max(...distances)).toBeLessThan(2);
});

test("a flow takes a text, by the quick text or by its fields, and leaves nothing to decide", async () => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a", "tem estoque?")] });
  const decisions = await page.getByRole("button", { name: /open decisions$/ }).innerText();
  await box(page, "Rectangle tem estoque?").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("step grava");
  await page.keyboard.press("Enter");
  await page.keyboard.type("-> tem estoque?");
  await page.keyboard.press("Enter");
  await line(page, "Quick text for flow grava -> tem estoque?").waitFor();
  await page.keyboard.type("label: sim");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).flows?.[1]).toMatchObject({ label: "sim" });
  await page.locator(".flow-text").getByText("sim", { exact: true }).waitFor();
  await box(page, "Flow from grava to tem estoque?, sim").waitFor();

  const long = "sim, quando todos os itens do pedido têm saldo no depósito principal";
  const label = fieldsOf(page, "flow grava -> tem estoque?").getByRole("textbox", { name: "Label" });
  await page.keyboard.press("F4");
  await label.fill(long);
  await label.press("Enter");
  await expect.poll(() => diagramIn(folder).flows[1].label).toBe(long);
  expect(await page.locator(".flow-text").getAttribute("title")).toBe(long); // What does not fit on the arrow.
  expect(await page.getByRole("button", { name: /open decisions$/ }).innerText()).toBe(decisions);
});

test("removing a shape removes its flows, says how many, and can be undone", async () => {
  const diagram = {
    ...project,
    shapes: [rectangle("a"), rectangle("b"), rectangle("c")],
    flows: [flow("create", "a"), flow("a", "b"), flow("b", "c")],
  };
  const { folder, page } = await openProject(diagram);
  await box(page, "Rectangle b").focus();
  await page.keyboard.press("Delete");
  await page.getByText(/^Removed .*\b2 flows\b/).first().waitFor();
  await expect.poll(() => diagramIn(folder)).toMatchObject({ shapes: [rectangle("a"), rectangle("c")], flows: [flow("create", "a")] });
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => diagramIn(folder)).toEqual(diagram);

  // The shapes stay when the system goes.
  await box(page, API).focus();
  await page.keyboard.press("Delete");
  await page.getByText(/^Removed system orders-api, .*\b1 flow\b/).first().waitFor();
  await expect.poll(() => diagramIn(folder).elements).toEqual([rates]);
  expect(diagramIn(folder)).toMatchObject({ shapes: diagram.shapes, flows: [flow("a", "b"), flow("b", "c")] });
});

test("shapes without a position move no box, are over nothing, and are always in the same place", async () => {
  const names = ["a", "b", "c", "d", "e", "f", "g", "loose"];
  const flows = [["create", "a"], ["a", "b"], ["b", "c"], ["b", "d"], ["d", "a"], ["c", "e"], ["d", "e"], ["f", "rates"], ["db", "g"], ["g", "g"]];
  const elements = [orders, { id: "stock", type: "system", name: "stock-api" }, rates];
  const plain = { formatVersion: 1, name: "Test", elements, relations: [{ id: "r", from: "create", to: "stock" }] };
  const diagram = { ...plain, shapes: names.map((name) => rectangle(name)), flows: flows.map(([from, to]) => flow(from!, to!)) };
  const placesIn = async (page: Page) => {
    const places = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".react-flow__node:not(.react-flow__node-item)")].map((one) => {
        const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(one.style.transform)!;
        return { id: one.dataset.id!, x: Number(x), y: Number(y), width: one.offsetWidth, height: one.offsetHeight };
      }),
    );
    return places.sort((one, other) => one.id.localeCompare(other.id));
  };
  const boxes = await placesIn((await openProject(plain)).page);
  const { page, url } = await openProject(diagram);
  const places = await placesIn(page);
  expect(places.filter(({ id }) => !names.includes(id))).toEqual(boxes);
  expect(places).toHaveLength(boxes.length + names.length);
  for (const one of places) {
    for (const other of places) {
      if (one === other) continue;
      const isApart =
        one.x + one.width <= other.x || other.x + other.width <= one.x || one.y + one.height <= other.y || other.y + other.height <= one.y;
      expect(isApart, `${one.id} and ${other.id}`).toBe(true);
    }
  }
  const again = await newPage();
  await again.goto(url);
  await drawingFitted(again);
  expect(await placesIn(again)).toEqual(places);
});

test("a loop does not keep Escape from going back to the drawing", async () => {
  const { page } = await openProject({
    ...project,
    shapes: [rectangle("a"), rectangle("b")],
    flows: [flow("a", "b"), flow("b", "a")],
  });
  await box(page, "Rectangle b").focus();
  await page.keyboard.press("Enter");
  await line(page, "Quick text for shape b").waitFor();
  await page.keyboard.press("Escape");
  await line(page, "Quick text for shape a").waitFor();
  await page.keyboard.press("Escape");
  await line(page, "Quick text for the drawing").waitFor();
});

test("a flow of an item goes to its system while that is collapsed", async () => {
  const { page } = await openProject({ ...project, shapes: [rectangle("a")], flows: [flow("create", "a")] });
  await box(page, API).focus();
  await page.keyboard.press("Space");
  await box(page, `${API}, collapsed`).waitFor();
  await box(page, "Flow from orders-api POST /orders to a").waitFor();
  await box(page, "Rectangle a").waitFor();
});

test("a drawing can start with a shape", async () => {
  const { folder, page } = await openProject({ formatVersion: 1, name: "Test", elements: [] });
  await shape(page, "Diamond").press("Enter");
  await page.keyboard.type("por onde começar?");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).shapes).toMatchObject([{ shape: "diamond", text: "por onde começar?" }]);
  await box(page, "Diamond por onde começar?").waitFor();
  expect(await page.locator("main .notice").count()).toBe(0);
});

test("a text being typed is not lost when the file changes", async () => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a", "valida")] });
  await box(page, "Rectangle valida").focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("consulta o saldo");
  const changed = JSON.stringify({ ...project, name: "Other", shapes: [rectangle("a", "valida")] }, null, 2);
  writeFileSync(fileIn(folder), changed);
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Reload" }).first().click();
  await page.getByText("consulta o saldo").first().waitFor();
  expect(textIn(folder)).toBe(changed);
});

test.each(["light", "dark"] as const)("the text and the outline of a shape can be read in %s colours", async (colorScheme) => {
  const folder = tempFolder();
  writeDiagram(folder, { ...project, shapes: [rectangle("a"), rectangle("b")], flows: [flow("a", "b", "sim")] });
  const { url } = await openCanvas(folder, "test.boxspec.json");
  const page = await newPage({ colorScheme });
  await page.goto(url);
  await drawingFitted(page);
  const colours = await page.evaluate(() => {
    const painter = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const light = (colour: string) => {
      painter.fillStyle = colour;
      painter.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...painter.getImageData(0, 0, 1, 1).data].map((part) => {
        const value = part / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (one: string, other: string) => {
      const [low, high] = [light(one), light(other)].sort((a, b) => a - b);
      return (high! + 0.05) / (low! + 0.05);
    };
    const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
    const fill = style(".generic .body").fill;
    const label = style(".flow-text");
    return {
      text: contrast(style(".shape-text").color, fill),
      outline: contrast(style(".generic .body").stroke, fill),
      label: contrast(label.color, label.backgroundColor),
      flow: contrast(style(".flow-head").stroke, label.backgroundColor),
    };
  });
  expect(colours.text).toBeGreaterThan(4.5);
  expect(colours.label).toBeGreaterThan(4.5);
  expect(colours.outline).toBeGreaterThan(3);
  expect(colours.flow).toBeGreaterThan(3);
});

test.each<[about: string, typed: string, reason: string | RegExp]>([
  ["Rectangle a", "status: change", /is for|takes only/],
  ["Rectangle a", "step", /./],
  ["Rectangle a", "-> nada", /No box/],
  [API, "label: sim", /label/],
])("in %s, %s is refused with the reason", async (about, typed, reason) => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a")] });
  const before = textIn(folder);
  await box(page, about).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(typed);
  await page.keyboard.press("Enter");
  const preview = page.locator("#quick-text-preview");
  await preview.getByText(reason).first().waitFor();
  expect(await line(page).inputValue()).toBe(typed);
  expect(textIn(folder)).toBe(before);
});

test("drawing shapes goes against nothing in the security policy of the page", async () => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a")], flows: [flow("create", "a", "sim")] });
  const complaints: string[] = [];
  page.on("console", (message) => complaints.push(message.text()));
  page.on("pageerror", (error) => complaints.push(error.message));
  const { x, y } = await middleOf(page, "rates");
  await dropShape(page, "Triangle", { x: x + 250, y });
  await text(page).waitFor();
  await page.keyboard.type("cuidado");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).shapes[1]?.text).toBe("cuidado"); // Before that, nothing is there to load.
  await page.reload();
  await box(page, "Triangle cuidado").waitFor();
  expect(complaints).toEqual([]);
});

test.each([-30.7, -27.2, -16.7])("a shape without a position goes around one that is at %s", async (y) => {
  const system = { id: "a", type: "system", name: "a", items: [{ id: "e", type: "endpoint", name: "GET /x" }] };
  const { page } = await openProject({
    formatVersion: 1,
    name: "Test",
    elements: [system],
    shapes: [rectangle("one"), rectangle("two")],
    flows: [flow("a", "two")],
    layout: { a: { x: 0, y: 0 }, one: { x: 330, y } },
  });
  await box(page, "Rectangle two").waitFor();
});

test("the first line of a text keeps its indentation", async () => {
  const { folder, page } = await openProject({ ...project, shapes: [rectangle("a")] });
  await box(page, "Rectangle a").focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("    if x");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("    y  ");
  await page.keyboard.press("Enter");
  await expect.poll(() => diagramIn(folder).shapes[0].text).toBe("    if x\n    y");
});
