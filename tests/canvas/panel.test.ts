import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, test } from "vitest";
import { ordersExample, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { publishedSchema } from "../published-schema.js";
import { openCanvas, openDecisions } from "./canvas.js";

const box = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** What the page says about the last change. */
const status = (page: Page, text: string | RegExp) => page.getByRole("status").getByText(text).waitFor();
/** The panel with the fields of what is selected. */
const panel = (page: Page, of: string) => page.getByRole("complementary", { name: `Fields of ${of}`, exact: true });
const select = (page: Page, name: string) => box(page, name).click({ position: { x: 20, y: 12 } });

/** Like an author does, by going to the list first. */
const choose = async (list: Locator, option: string) => {
  await list.focus();
  await list.selectOption(option);
};

const ORDERS = "System orders-api, build, project Loja";
const STOCK = "System stock-api, change, project Estoque";
const ordersText = readFileSync(join(ordersExample, "orders.boxspec.json"), "utf8");
const ordersIn = (folder: string) => readFileSync(join(folder, "orders.boxspec.json"), "utf8");

test("a field is saved when the author leaves it, as one step to undo", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await openDecisions(page);
  await select(page, STOCK);
  const stack = panel(page, "system stock-api").getByLabel("Stack", { exact: true });
  expect(await stack.inputValue()).toBe("Go");
  await stack.fill("");
  await stack.pressSequentially("Rust, Axum");
  expect(ordersIn(folder)).toBe(ordersText);
  await page.keyboard.press("Tab");
  await status(page, "Set stack of system stock-api to Rust, Axum.");
  expect(ordersIn(folder)).toBe(ordersText.replace('"stack": "Go"', '"stack": "Rust, Axum"'));
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => stack.inputValue()).toBe("Go");
  expect(ordersIn(folder)).toBe(ordersText);

  // Empty means not defined, and the open decision comes back.
  await stack.fill(" ");
  await page.keyboard.press("Enter");
  await status(page, "Cleared stack of system stock-api.");
  await page.getByRole("list", { name: "Open decisions" }).getByText("stock-api: stack not defined").waitFor();
  expect(ordersIn(folder)).toBe(ordersText.replace('      "stack": "Go",\n', ""));
});

/** What the panel leaves to other parts of the page. */
const NOT_IN_PANEL = ["id", "type", "formatVersion", "items", "elements", "relations", "shapes", "flows", "projects", "layout"];

const everyType = {
  formatVersion: 1,
  name: "Test",
  projects: [{ id: "loja", name: "Loja" }],
  elements: [
    {
      id: "api",
      type: "system",
      name: "api",
      items: [
        { id: "e", type: "endpoint", name: "GET /x" },
        { id: "c", type: "component", name: "Part" },
        { id: "t", type: "tool", name: "find" },
        { id: "m", type: "model", name: "ranker" },
        { id: "tr", type: "training", name: "fit" },
        { id: "ev", type: "evaluation", name: "holdout" },
        { id: "mo", type: "monitoring", name: "drift" },
        { id: "ll", type: "llm", name: "writer" },
        { id: "pr", type: "prompt", name: "explain" },
        { id: "d", type: "database", name: "db" },
        { id: "q", type: "queue", name: "jobs" },
      ],
    },
    { id: "sd", type: "database", name: "rates" },
    { id: "sq", type: "queue", name: "events" },
    { id: "ds", type: "dataset", name: "offers" },
    { id: "reg", type: "modelRegistry", name: "models" },
    { id: "vs", type: "vectorStore", name: "explanations" },
    { id: "tb", type: "table", name: "orders" },
  ],
  relations: [{ id: "r", from: "e", to: "sd" }],
  shapes: [{ id: "s", shape: "rectangle", text: "check" }],
  flows: [{ id: "f", from: "e", to: "s" }],
};

test("the panel can edit every field of the format", async () => {
  const schema = JSON.parse(publishedSchema);
  const resolve = (part: any): any => (part.$ref ? { ...resolve(schema.$defs[part.$ref.split("/").at(-1)]), ...part } : part);
  const folder = tempFolder();
  writeDiagram(folder, everyType);
  const { page } = await openCanvas(folder, "test.boxspec.json");

  /** Every field of an object of the format has a control, also in the entries of its lists. */
  const check = async (fields: Locator, properties: object, nameOf: (field: string) => string) => {
    for (const [field, property] of Object.entries(properties)) {
      if (NOT_IN_PANEL.includes(field) && nameOf("") === "") continue;
      // Branch fields belong to an experiment drawing; the architecture panel leaves them out.
      if (field === "verdict" || field === "condition") continue;
      const name = nameOf(field);
      const options = property.anyOf ?? [property];
      const isNotApplicable = (option: any) => option.$ref?.endsWith("/notApplicable");
      if (options.some(isNotApplicable)) await fields.getByRole("checkbox", { name: `${name} n/a`, exact: true }).waitFor();
      const value = options.find((option: any) => !isNotApplicable(option));
      if (!value) continue;
      // A note of an entry only takes room when the author asks for it.
      const [, list, inner] = /^(.+) (note)$/.exec(name) ?? [];
      if (inner) await fields.getByRole("button", { name: `Add note to ${list}`, exact: true }).click();
      const object = value.$ref?.endsWith("/tableSource") || value.anyOf ? resolve(value.anyOf?.find((option: any) => option.$ref?.endsWith("/tableSource")) ?? value) : undefined;
      if (object?.properties) {
        await fields.getByLabel(`${name} kind`, { exact: true }).waitFor();
        await fields.getByLabel(`${name} location`, { exact: true }).waitFor();
        continue;
      }
      const entry = value.type === "array" ? resolve(value.items) : undefined;
      if (!entry || value.items.$ref?.endsWith("/line")) {
        // One control, such as one line of text for each entity.
        await fields.getByLabel(name, { exact: true }).waitFor();
        continue;
      }
      await fields.getByRole("button", { name: `Add to ${name}`, exact: true }).click();
      if (entry.properties) await check(fields, entry.properties, (inner) => `${name} 1 ${inner}`);
      else await fields.getByLabel(`${name} 1`, { exact: true }).waitFor();
    }
  };
  const words = (field: string) => field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  const label = (field: string) => words(field).replace(/^./, (letter) => letter.toUpperCase());

  /** And no more than that: "not applicable" is only where the format accepts it. */
  const checkMarks = async (fields: Locator, properties: object) => {
    const marked = Object.entries(properties)
      .filter(([, property]) => (property.anyOf ?? [property]).some((option: any) => option.$ref?.endsWith("/notApplicable")))
      .map(([field]) => `${label(field)} n/a`);
    const shown = await fields.getByRole("checkbox").evaluateAll((marks) => marks.map((mark) => mark.getAttribute("aria-label")));
    expect(shown.sort()).toEqual(marked.sort());
  };

  await check(panel(page, "the diagram"), schema.properties, label);
  const types: [definition: string, boxName: string, title: string][] = [
    ["system", "System api, build", "system api"],
    ["endpoint", "Endpoint GET /x of api, build", "endpoint GET /x"],
    ["component", "Component Part of api, build", "component Part"],
    ["tool", "Tool find of api, build", "tool find"],
    ["model", "Model ranker of api, build", "model ranker"],
    ["training", "Training fit of api, build", "training fit"],
    ["evaluation", "Evaluation holdout of api, build", "evaluation holdout"],
    ["monitoring", "Monitoring drift of api, build", "monitoring drift"],
    ["llm", "Llm writer of api, build", "llm writer"],
    ["prompt", "Prompt explain of api, build", "prompt explain"],
    ["database", "Database db of api, build", "database db"],
    ["queue", "Queue jobs of api, build", "queue jobs"],
    ["sharedDatabase", "Shared database rates, build", "database rates"],
    ["sharedQueue", "Shared queue events, build", "queue events"],
    ["dataset", "Shared dataset offers, build", "dataset offers"],
    ["modelRegistry", "Shared modelRegistry models, build", "modelRegistry models"],
    ["vectorStore", "Shared vectorStore explanations, build", "vectorStore explanations"],
    ["table", "Shared table orders, build", "table orders"],
    ["relation", "Relation from api GET /x to rates", "relation api GET /x -> rates"],
    ["shape", "Rectangle check", "shape check"],
    ["flow", "Flow from api GET /x to check", "flow api GET /x -> check"],
    ["project", "Project Loja, empty", "project Loja"],
  ];
  for (const [definition, boxName, title] of types) {
    if (["relation", "shape", "flow", "project"].includes(definition)) await box(page, boxName).focus();
    else await select(page, boxName);
    await check(panel(page, title), schema.$defs[definition].properties, label);
    await checkMarks(panel(page, title), schema.$defs[definition].properties);
  }
});

test("the panel of an experiment drawing edits the experiment boxes and the branch fields", async () => {
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    diagramKind: "experiment",
    elements: [
      { id: "h", type: "hypothesis", name: "H" },
      { id: "p", type: "premises", name: "P" },
      { id: "d", type: "data", name: "D" },
      { id: "b", type: "baseline", name: "B" },
      { id: "v", type: "variant", name: "V" },
      { id: "m", type: "metric", name: "M" },
      { id: "pr", type: "protocol", name: "Protocol" },
      { id: "c", type: "decisionCriterion", name: "C" },
      { id: "r", type: "result", name: "R" },
    ],
    relations: [{ id: "yes", from: "c", to: "v", verdict: "confirma", condition: "AUC ≥ 0,85" }],
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await box(page, "Hypothesis H, build").click({ position: { x: 20, y: 12 } });
  await panel(page, "hypothesis H").getByLabel("Statement", { exact: true }).waitFor();
  await panel(page, "hypothesis H").getByLabel("Minimum effect", { exact: true }).waitFor();
  await box(page, "Decision criterion C, build").focus();
  await panel(page, "decisionCriterion C").getByLabel("Rule", { exact: true }).waitFor();
  await box(page, "Relation from C to V").focus();
  await panel(page, "relation C -> V").getByLabel("Verdict", { exact: true }).waitFor();
  await panel(page, "relation C -> V").getByLabel("Condition", { exact: true }).waitFor();
});

test("each kind of field is saved as the format expects", async () => {
  const folder = tempFolder();
  const known = { name: "sku", type: "string ", required: true, note: "min 1" };
  const diagram: any = structuredClone(everyType);
  diagram.elements[0].items[0].input = [known];
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const saved = () => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8"));

  await select(page, "Endpoint GET /x of api, build");
  let fields = panel(page, "endpoint GET /x");
  // Enter goes on to the next entry, and nothing is saved before the list is left.
  await fields.getByLabel("Input 1 name", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(" coupon ");
  await page.keyboard.press("Tab");
  await page.keyboard.type("string");
  // Not said, required, and then optional.
  const mark = fields.getByRole("button", { name: "Input 2 required", exact: true });
  await mark.click();
  await mark.click();
  expect(await mark.innerText()).toBe("optional");
  await fields.getByRole("button", { name: "Add to Input", exact: true }).click();
  expect(saved()).toEqual(diagram);
  await fields.getByLabel("Errors", { exact: true }).fill("404: unknown\n\n 409: sold out ");
  await status(page, /^Set input of endpoint GET \/x to /);
  await choose(fields.getByLabel("Status", { exact: true }), "change");
  await status(page, "Set status of endpoint GET /x to change.");
  expect(saved().elements[0].items[0]).toEqual({
    ...diagram.elements[0].items[0],
    // What was already there stays as it was, and an entry with nothing is left out.
    input: [known, { name: "coupon", type: "string", required: false }],
    errors: ["404: unknown", "409: sold out"],
    status: "change",
  });
  await fields.getByRole("button", { name: "Delete Input 1", exact: true }).click();
  await expect.poll(() => saved().elements[0].items[0].input).toEqual([{ name: "coupon", type: "string", required: false }]);
  await fields.getByRole("button", { name: "Delete Input 1", exact: true }).click();
  await status(page, "Cleared input of endpoint GET /x.");
  expect(saved().elements[0].items[0]).not.toHaveProperty("input");

  await select(page, "Shared queue events, build");
  fields = panel(page, "queue events");
  await fields.getByRole("button", { name: "Add to Topics", exact: true }).click();
  await page.keyboard.type("order.created");
  await fields.getByRole("button", { name: "Add to Topics 1 fields", exact: true }).click();
  await page.keyboard.type("order_id");
  await choose(fields.getByLabel("Owner", { exact: true }), "api");
  await status(page, "Set owner of queue events to api.");
  expect(saved().elements[2]).toMatchObject({
    topics: [{ name: "order.created", fields: [{ name: "order_id" }] }],
    owner: "api",
  });

  await select(page, "Model ranker of api, build");
  fields = panel(page, "model ranker");
  await fields.getByLabel("Task", { exact: true }).fill("ordenar ofertas");
  await choose(fields.getByLabel("Model type", { exact: true }), "own");
  await fields.getByLabel("Version", { exact: true }).fill("2026-12-01");
  await fields.getByRole("button", { name: "Add to Input", exact: true }).click();
  await page.keyboard.type("user_id");
  await fields.getByLabel("Latency", { exact: true }).fill("80 ms");
  await fields.getByLabel("Version", { exact: true }).focus();
  await status(page, "Set latency of model ranker to 80 ms.");
  await fields.getByRole("checkbox", { name: "Target cost n/a", exact: true }).click();
  await status(page, 'Set targetCost of model ranker to {"notApplicable":true}.');
  expect(saved().elements[0].items.find((item: { id: string }) => item.id === "m")).toMatchObject({
    task: "ordenar ofertas",
    modelType: "own",
    version: "2026-12-01",
    input: [{ name: "user_id" }],
    latency: "80 ms",
    targetCost: { notApplicable: true },
  });

  await select(page, "Training fit of api, build");
  fields = panel(page, "training fit");
  await fields.getByLabel("Trigger", { exact: true }).fill("nightly");
  await fields.getByLabel("Input data", { exact: true }).fill("offers and clicks");
  await fields.getByLabel("Output artifact", { exact: true }).fill("offer-ranker");
  await fields.getByLabel("Trigger", { exact: true }).focus();
  await status(page, "Set outputArtifact of training fit to offer-ranker.");
  expect(saved().elements[0].items.find((item: { id: string }) => item.id === "tr")).toMatchObject({
    trigger: "nightly",
    inputData: "offers and clicks",
    outputArtifact: "offer-ranker",
  });

  await select(page, "Llm writer of api, build");
  fields = panel(page, "llm writer");
  await fields.getByLabel("Model", { exact: true }).fill("gpt-4.1");
  await fields.getByRole("checkbox", { name: "Parameters n/a", exact: true }).click();
  await status(page, 'Set parameters of llm writer to {"notApplicable":true}.');
  expect(saved().elements[0].items.find((item: { id: string }) => item.id === "ll")).toMatchObject({
    model: "gpt-4.1",
    parameters: { notApplicable: true },
  });

  await box(page, "Relation from api GET /x to rates").focus();
  fields = panel(page, "relation api GET /x -> rates");
  await choose(fields.getByLabel("Sync", { exact: true }), "async");
  await fields.getByLabel("Scenarios", { exact: true }).fill("known: price\nunknown: 404");
  await choose(fields.getByLabel("To", { exact: true }), "events");
  await status(page, "Set to of relation GET /x -> rates to sq.");
  expect(saved().relations).toEqual([
    { id: "r", from: "e", to: "sq", sync: false, scenarios: ["known: price", "unknown: 404"] },
  ]);
});

test("the panel suggests the known kinds and accepts any other", async () => {
  const folder = tempFolder();
  writeDiagram(folder, everyType);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const [system] = everyType.elements;
  const saved = () => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements[0];

  await select(page, "System api, build");
  let kind = panel(page, "system api").getByRole("combobox", { name: "Kind", exact: true });
  const suggestions = await kind.evaluate((input: any) => [...input.list.options].map(({ value }) => value));
  expect(suggestions).toEqual(["api", "worker", "dag", "frontend", "agent"]);
  await kind.fill("worker");
  await page.keyboard.press("Enter");
  await status(page, "Set kind of system api to worker.");
  expect(saved()).toEqual({ ...system, kind: "worker" });

  await select(page, "Component Part of api, build");
  kind = panel(page, "component Part").getByRole("combobox", { name: "Kind", exact: true });
  await kind.fill("cálculo de frete");
  await page.keyboard.press("Tab");
  await status(page, "Set kind of component Part to cálculo de frete.");
  expect(saved().items[1]).toEqual({ ...system!.items![1], kind: "cálculo de frete" });
  await kind.fill("");
  await page.keyboard.press("Tab");
  await status(page, "Cleared kind of component Part.");
  expect(saved().items[1]).toEqual(system!.items![1]);
});

test("a field can be marked as not applicable and back", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await openDecisions(page);
  await select(page, "Endpoint POST /orders of orders-api, build");
  const fields = panel(page, "endpoint POST /orders");
  const mark = fields.getByRole("checkbox", { name: "Authentication n/a" });
  const control = fields.getByLabel("Authentication", { exact: true });
  expect(await mark.isChecked()).toBe(false);
  await mark.click();
  await status(page, 'Set authentication of endpoint POST /orders to {"notApplicable":true}.');
  await control.waitFor({ state: "hidden" });
  expect(JSON.parse(ordersIn(folder)).elements[0].items[0].authentication).toEqual({ notApplicable: true });

  await mark.click();
  await status(page, "Cleared authentication of endpoint POST /orders.");
  await page.getByText("orders-api POST /orders: authentication not defined").waitFor();
  expect(await control.inputValue()).toBe("");
  // What the mark replaced is one step away.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => mark.isChecked()).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => control.isVisible()).toBe(true);
  expect(await control.inputValue()).toBe("Bearer JWT");
  expect(ordersIn(folder)).toBe(ordersText);
});

test("notes and questions keep their line breaks", async () => {
  const folder = tempFolder();
  const system = { id: "a", type: "system", name: "api", notes: ["one\r\ntwo", "other"] };
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [system] });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const saved = () => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements[0];
  await select(page, "System api, build");
  const fields = panel(page, "system api");
  await fields.getByRole("button", { name: "Add to Questions" }).click();
  await page.keyboard.type("first");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("  second");

  // The file had its own kind of line break, and the caret stays where the author types.
  const note = fields.getByLabel("Notes 1", { exact: true });
  expect(await note.inputValue()).toBe("one\ntwo");
  await note.focus();
  await note.evaluate((area) => (area as unknown as { setSelectionRange(start: number, end: number): void }).setSelectionRange(3, 3));
  await page.keyboard.press("Enter");
  await page.keyboard.type("and a half");
  await page.keyboard.press("Tab");
  await fields.getByLabel("Name", { exact: true }).focus();
  await expect.poll(saved).toEqual({
    ...system,
    notes: ["one\r\nand a half\r\ntwo", "other"],
    questions: ["first\n\n  second"],
  });
});

test("clicking an open decision opens its field", async () => {
  const folder = ordersFolder();
  const diagram = JSON.parse(ordersText);
  const [orders, stock] = diagram.elements;
  diagram.questions = ["quem paga o frete?"];
  delete stock.stack;
  delete orders.items[0].input;
  orders.items[3].questions = ["uma?", "duas\nlinhas?"];
  diagram.relations[3].protocol = "gRPC";
  diagram.elements.push({ id: "events", type: "queue", name: "events" });
  // The box of an item is not in the drawing while its system is collapsed.
  diagram.layout["orders-api"].collapsed = true;
  writeDiagram(folder, diagram, "orders.boxspec.json");
  const before = ordersIn(folder);
  const { page } = await openCanvas(folder);
  const list = page.getByRole("list", { name: "Open decisions" });
  await openDecisions(page);
  const focused = () => page.evaluate("document.activeElement.getAttribute('aria-label')");

  const expected: [decision: string, title: string, control: string][] = [
    ["Author's question: quem paga o frete?", "the diagram", "Questions 1"],
    ["orders-api POST /orders: input not defined", "endpoint POST /orders", "Add to Input"],
    ["orders-api GET /orders/{order_id}: error responses not defined", "endpoint GET /orders/{order_id}", "Errors"],
    ["Author's question about orders-api OrderService: uma?", "component OrderService", "Questions 1"],
    ["Author's question about orders-api OrderService:\nduas\nlinhas?", "component OrderService", "Questions 2"],
    ["stock-api: stack not defined", "system stock-api", "Stack"],
    ["events: technology not defined", "queue events", "Technology"],
    ["events: owner not defined", "queue events", "Owner"],
    [
      'orders-api OrderService -> stock-api GET /stock/{sku}: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint',
      "relation orders-api OrderService -> stock-api GET /stock/{sku}",
      "Protocol",
    ],
    ["stock-api -> orders-api: destination endpoint not defined", "relation stock-api -> orders-api", "To"],
    ["stock-api -> orders-api: failure behavior not defined", "relation stock-api -> orders-api", "On failure"],
    [
      "Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?",
      "relation stock-api -> orders-api",
      "Questions 1",
    ],
  ];
  expect(await list.getByRole("listitem").allInnerTexts()).toEqual(expected.map(([decision]) => decision));
  for (const [index, [, title, control]] of expected.entries()) {
    await list.getByRole("button").nth(index).click();
    await panel(page, title).waitFor();
    await expect.poll(focused).toBe(control);
  }
  expect(ordersIn(folder)).toBe(before);
});

test("open decisions can be answered one after the other, without a lost click", async () => {
  const folder = tempFolder();
  const system = (id: string) => ({ id, type: "system", name: id });
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: ["a", "b", "c", "d"].map(system) });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const list = page.getByRole("list", { name: "Open decisions" });
  await openDecisions(page);
  // Each answer takes its decision out of the list, which moves the next ones.
  for (const [name, stack] of [["a", "Go"], ["b", "Rust"], ["c", "Python"], ["d", "Java"]] as const) {
    await list.getByRole("button", { name: `${name}: stack not defined` }).click();
    await expect.poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("Stack");
    await panel(page, `system ${name}`).waitFor();
    await page.keyboard.type(stack);
  }
  await page.keyboard.press("Enter");
  await page.getByText("No open decisions").waitFor();
  const stacks = () =>
    JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements.map(({ stack }: { stack: string }) => stack);
  await expect.poll(stacks).toEqual(["Go", "Rust", "Python", "Java"]);
});

test("the panel works with the keyboard and its fields have labels", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await box(page, STOCK).waitFor();
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const focused = () => page.evaluate("document.activeElement.getAttribute('aria-label')");
  const goTo = async (name: string) => {
    for (let count = 0; count < 80; count++) {
      if ((await focused()) === name) return;
      await press("Tab");
    }
    throw new Error(`Tab does not reach ${name}`);
  };

  // From a box to its fields and back.
  await goTo(STOCK);
  await press("F4");
  expect(await focused()).toBe("Stack");
  await press("ControlOrMeta+a");
  await page.keyboard.type("Rust");
  await press("Escape"); // Gives up what was typed.
  const stack = panel(page, "system stock-api").getByLabel("Stack", { exact: true });
  expect(await stack.inputValue()).toBe("Go");
  await goTo("Add to Requirements");
  await press("Enter");
  await page.keyboard.type("p95");
  await press("Tab");
  await page.keyboard.type("300 ms");
  await press("F4");
  await status(page, 'Set requirements of system stock-api to [{"name":"p95","value":"300 ms"}].');
  expect(await focused()).toBe(STOCK);
  const saved = ordersText.replace(
    '"repository": "stock-api",',
    '"repository": "stock-api",\n      "requirements": [{ "name": "p95", "value": "300 ms" }],',
  );
  expect(JSON.parse(ordersIn(folder))).toEqual(JSON.parse(saved));

  // A relation too, which only its arrow shows.
  await goTo("Relation from stock-api to orders-api");
  await press("F4");
  expect(await focused()).toBe("Protocol");
  await goTo("Timeout");
  await page.keyboard.type("2 s");
  await press("Enter");
  await status(page, "Set timeout of relation stock-api -> orders-api to 2 s.");
  await press("F4");
  expect(await focused()).toBe("Relation from stock-api to orders-api");
  await press("Delete");
  await status(page, "Removed relation stock-api -> orders-api.");

  const diagram = JSON.parse(ordersIn(folder));
  expect(diagram.relations).toHaveLength(6);
  // Every control has a name, whatever is selected.
  for (const { id } of [...diagram.elements.flatMap((element: any) => [element, ...element.items]), ...diagram.relations]) {
    await page.locator(`[data-id="${id}"]`).focus();
    const names = await page
      .getByRole("complementary")
      .locator("input, textarea, select, button")
      .evaluateAll((controls) => controls.map((control) => control.getAttribute("aria-label")));
    expect(names.length).toBeGreaterThan(3);
    expect(names).not.toContain(null);
    expect(new Set(names).size).toBe(names.length);
  }
});

test("a relation can be selected with the mouse", async () => {
  const { page } = await openCanvas(ordersFolder());
  const arrow = box(page, "Relation from stock-api to orders-api");
  // Its line, and not the middle of the area that it takes.
  const { x, y } = (await arrow.locator(".react-flow__edge-path").evaluate((path: any) => {
    const point = path.getPointAtLength(path.getTotalLength() / 3).matrixTransform(path.getScreenCTM());
    return { x: point.x, y: point.y };
  })) as { x: number; y: number };
  await page.mouse.click(x, y);
  await panel(page, "relation stock-api -> orders-api").waitFor();
  expect(await arrow.getAttribute("class")).toContain("selected");
  await page.getByRole("button", { name: "Remove" }).waitFor();
  expect(await page.getByRole("button", { name: "Rename" }).count()).toBe(0);
  // Nothing selected: the diagram itself.
  await page.locator(".react-flow__pane").click({ position: { x: 300, y: 5 } });
  await panel(page, "the diagram").waitFor();
});

/** What a control says is wrong with it. */
const problemOf = async (page: Page, control: Locator) => {
  await expect.poll(() => control.getAttribute("aria-invalid")).toBe("true");
  return page.locator(`[id="${await control.getAttribute("aria-describedby")}"]`).innerText();
};

test("an invalid value shows the reason next to the field and is not saved", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, STOCK);
  const fields = panel(page, "system stock-api");
  const name = fields.getByLabel("Name", { exact: true });
  await name.fill("Orders API");
  await page.keyboard.press("Enter");
  expect(await problemOf(page, name)).toBe(
    "This gives the same export file as name of orders-api. Rename one of them.",
  );
  expect(ordersIn(folder)).toBe(ordersText);
  // Typing again takes the reason away, and the refused text can be given up.
  await name.press("End");
  await page.keyboard.type("!");
  expect(await name.getAttribute("aria-invalid")).toBe("false");
  await page.keyboard.press("Enter");
  await problemOf(page, name);
  await fields.getByRole("button", { name: "Discard Name" }).click();
  expect(await name.inputValue()).toBe("stock-api");

  // Inside a list, next to the entry that has the problem, whatever was left empty before it.
  const add = fields.getByRole("button", { name: "Add to Requirements" });
  await add.click();
  await add.click();
  await fields.getByLabel("Requirements 2 name", { exact: true }).fill("p95");
  await fields.getByLabel("Requirements 2 value", { exact: true }).fill("1 s");
  await add.click();
  await page.keyboard.type("uptime");
  await name.focus();
  const value = fields.getByLabel("Requirements 2 value", { exact: true });
  expect(await problemOf(page, value)).toBe("This is empty. Write a value.");
  expect(await fields.getByLabel("Requirements 1 value", { exact: true }).getAttribute("aria-invalid")).toBe("false");
  expect(ordersIn(folder)).toBe(ordersText);
  await value.fill("99%");
  await name.focus();
  await status(page, /^Set requirements of system stock-api to /);

  // A problem that the change causes in another place is shown where the change was made.
  const list = fields.getByLabel("Status", { exact: true });
  await choose(list, "existing");
  expect(await problemOf(page, list)).toMatch(/^status of GET \/stock\/\{sku\}: An existing system gets no file/);
  expect(JSON.parse(ordersIn(folder)).elements[1].status).toBe("change");
});

test("a relation inside one system says why it has no scenarios", async () => {
  const { page } = await openCanvas(ordersFolder());
  await box(page, "Relation from orders-api POST /orders to orders-api OrderService").focus();
  const fields = panel(page, "relation orders-api POST /orders -> orders-api OrderService");
  await fields.getByText("This one stays inside one system.").waitFor();
  expect(await fields.getByLabel("Scenarios", { exact: true }).count()).toBe(0);
});

test("a refused value stays when something else is selected", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, STOCK);
  await panel(page, "system stock-api").getByLabel("Name", { exact: true }).fill("Orders API");
  await select(page, ORDERS);
  await panel(page, "system orders-api").getByRole("button", { name: "name of system stock-api" }).click();
  const name = panel(page, "system stock-api").getByLabel("Name", { exact: true });
  expect(await name.inputValue()).toBe("Orders API");
  await problemOf(page, name);
  await expect.poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("Name");

  // Without its system there is no field for it, but it can still be copied.
  await box(page, STOCK).focus();
  await page.keyboard.press("Delete");
  const unsaved = page.getByRole("alert", { name: "This change is not in the file." });
  await unsaved.getByText("Set name of system stock-api to Orders API.").waitFor();
});

test("what is being typed is not lost when the file changes outside or the server stops", async () => {
  const folder = ordersFolder();
  const path = join(folder, "orders.boxspec.json");
  const { page, stop } = await openCanvas(folder);
  await select(page, STOCK);
  const stack = panel(page, "system stock-api").getByLabel("Stack", { exact: true });
  await stack.fill("Rust");
  const outside = ordersText.replace('"stack": "Go"', '"stack": "Zig"');
  writeFileSync(path, outside);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  const conflict = page.getByRole("alert", { name: "The file was changed outside this page." });
  await conflict.waitFor();
  // It can be finished, but nothing else can be started.
  expect(await stack.inputValue()).toBe("Rust");
  await page.keyboard.type(", Axum");
  expect(await panel(page, "system stock-api").getByLabel("Repository").getAttribute("readonly")).not.toBeNull();
  await conflict.getByRole("button", { name: "Reload" }).click();
  const unsaved = page.getByRole("alert", { name: "This change is not in the file." });
  await unsaved.getByText("Set stack of system stock-api to Rust, Axum.").waitFor();
  expect(await stack.inputValue()).toBe("Zig");
  expect(readFileSync(path, "utf8")).toBe(outside);
  await unsaved.getByRole("button", { name: "Discard" }).click();

  await stop();
  await stack.fill("Odin");
  await page.keyboard.press("Enter");
  const failed = page.getByRole("alert", { name: "This change is not saved." });
  await failed.getByText("Set stack of system stock-api to Odin.").waitFor();
  expect(await stack.inputValue()).toBe("Odin");
  expect(readFileSync(path, "utf8")).toBe(outside);
});

test("closing the page asks about a field that was not saved yet", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, STOCK);
  await panel(page, "system stock-api").getByLabel("Name", { exact: true }).fill("Orders API");
  await page.keyboard.press("Enter");
  const question = page.waitForEvent("dialog");
  const leaving = page.reload().catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await leaving;
});

test("a field that changed while it was being typed is not replaced without asking", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, ORDERS);
  const fields = panel(page, "system orders-api");
  // Refused, so it stays while the same name is changed by the other way.
  const name = fields.getByLabel("Name", { exact: true });
  await name.fill("stock-api");
  await page.keyboard.press("Enter");
  await problemOf(page, name);
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "New name" }).fill("sales-api");
  await page.keyboard.press("Enter");
  await status(page, "Renamed system orders-api to sales-api.");
  const renamed = panel(page, "system sales-api");
  const again = renamed.getByLabel("Name", { exact: true });
  await again.fill("shop-api");
  await page.keyboard.press("Enter");
  expect(await problemOf(page, again)).toBe("This was changed to sales-api while you were typing.");
  expect(JSON.parse(ordersIn(folder)).elements[0].name).toBe("sales-api");
  await renamed.getByRole("button", { name: "Replace Name" }).click();
  await status(page, "Renamed system sales-api to shop-api.");
});

test("a refused value is only saved when the author goes back to it", async () => {
  const folder = tempFolder();
  const system = (id: string) => ({ id, type: "system", name: id });
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: ["a", "b", "c"].map(system) });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const names = () =>
    JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements.map(({ name }: { name: string }) => name);
  await select(page, "System b, build");
  await panel(page, "system b").getByLabel("Name", { exact: true }).fill("a");
  await select(page, "System a, build");
  await panel(page, "system a").getByLabel("Name", { exact: true }).fill("z");
  // Now the diagram would accept it, but nobody asked for it again.
  await select(page, "System c, build");
  await expect.poll(names).toEqual(["z", "b", "c"]);
  await select(page, "System z, build");
  await panel(page, "system z").getByLabel("Stack", { exact: true }).fill("Go");
  await page.keyboard.press("Enter");
  await status(page, "Set stack of system z to Go.");
  expect(names()).toEqual(["z", "b", "c"]);
  await panel(page, "system z").getByRole("button", { name: "name of system b" }).click();
  await panel(page, "system b").getByLabel("Name", { exact: true }).press("Enter");
  await status(page, "Renamed system b to a.");
});

test("a list does not grow while nothing can be saved", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, ORDERS);
  writeFileSync(join(folder, "orders.boxspec.json"), ordersText.replace('"stack": "Go"', '"stack": "Rust"'));
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("alert", { name: "The file was changed outside this page." }).waitFor();
  const fields = panel(page, "system orders-api");
  await fields.getByLabel("Requirements 1 name", { exact: true }).press("Enter");
  expect(await fields.getByLabel("Requirements 3 name", { exact: true }).count()).toBe(0);
  expect(await fields.getByRole("button", { name: "Add to Requirements" }).isDisabled()).toBe(true);
});

test("what the author did not touch in a field stays as it was in the file", async () => {
  const folder = tempFolder();
  const topics = [{ name: "one", fields: [] }, { name: "two" }];
  const queue = { id: "q", type: "queue", name: "events", topics, notes: ["a\r\nb\nc"] };
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [queue] });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await select(page, "Shared queue events, build");
  const fields = panel(page, "queue events");
  await fields.getByLabel("Topics 2 name", { exact: true }).fill("three");
  const note = fields.getByLabel("Notes 1", { exact: true });
  await note.fill("a\nbb\nc");
  await fields.getByLabel("Name", { exact: true }).focus();
  await expect
    .poll(() => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements[0])
    .toEqual({ ...queue, topics: [topics[0], { name: "three" }], notes: ["a\r\nbb\nc"] });
});

test("a table source is a kind and a location, saved as one object", async () => {
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    elements: [{ id: "tb", type: "table", name: "events" }],
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  await box(page, "Shared table events, build").click({ position: { x: 20, y: 12 } });
  const fields = panel(page, "table events");
  await fields.getByLabel("Source kind", { exact: true }).selectOption("warehouse");
  await fields.getByLabel("Source location", { exact: true }).fill("bigquery: shop.analytics.events");
  await page.keyboard.press("Enter");
  await status(page, "Set source of table events to warehouse · bigquery: shop.analytics.events.");
  await expect
    .poll(() => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements[0].source)
    .toEqual({ kind: "warehouse", location: "bigquery: shop.analytics.events" });
  await fields.getByLabel("Source location", { exact: true }).fill("");
  await page.keyboard.press("Enter");
  await fields.getByLabel("Source kind", { exact: true }).selectOption("");
  await status(page, "Cleared source of table events.");
  await expect.poll(() => JSON.parse(readFileSync(join(folder, "test.boxspec.json"), "utf8")).elements[0].source).toBeUndefined();
});

test("going back to a list lands on its first entry, not on what deletes it", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, ORDERS);
  const fields = panel(page, "system orders-api");
  await fields.getByLabel("Requirements 1 value", { exact: true }).fill("");
  await select(page, STOCK);
  await panel(page, "system stock-api").getByRole("button", { name: "requirements of system orders-api" }).click();
  await expect
    .poll(() => page.evaluate("document.activeElement.getAttribute('aria-label')"))
    .toBe("Requirements 1 name");
});
