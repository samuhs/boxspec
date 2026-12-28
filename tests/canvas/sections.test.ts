import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { ordersExample, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { openCanvas, openDecisions } from "./canvas.js";

// How the fields are shown: in sections that close, with the lists as tables, and what is open apart from what is empty.
// What each field saves is in panel.test.ts.

const ordersText = readFileSync(join(ordersExample, "orders.boxspec.json"), "utf8");
const fields = (page: Page) => page.getByRole("complementary");
/** Its name also says how many decisions are open in it. */
const toggle = (page: Page, name: string) => fields(page).getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const select = (page: Page, id: string) => page.locator(`[data-id="${id}"]`).focus();
const focused = (page: Page) => page.evaluate("document.activeElement.getAttribute('aria-label')");
const endpointIn = (folder: string) => JSON.parse(readFileSync(join(folder, "orders.boxspec.json"), "utf8")).elements[0].items[0];

test("the fields of each type are in sections, and none is left out", async () => {
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    projects: [{ id: "p", name: "Loja" }],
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
        ],
      },
      { id: "q", type: "queue", name: "events" },
      { id: "ds", type: "dataset", name: "offers" },
      { id: "reg", type: "modelRegistry", name: "models" },
      { id: "vs", type: "vectorStore", name: "explanations" },
      { id: "tb", type: "table", name: "orders" },
    ],
    relations: [{ id: "r", from: "api", to: "q" }],
    shapes: [{ id: "s", shape: "rectangle", text: "check" }],
    flows: [{ id: "f", from: "e", to: "s" }],
  });
  const { page } = await openCanvas(folder, "test.boxspec.json");
  const sectionsOf = () =>
    fields(page)
      .getByRole("region")
      .evaluateAll((all) =>
        Object.fromEntries(
          all.map((one) => [
            one.getAttribute("aria-label"),
            [...one.querySelectorAll<HTMLElement>("[data-field]")].map(({ dataset }) => dataset.field),
          ]),
        ),
      );
  const notes = { "Notes and questions": ["notes", "questions"] };
  const expected: [id: string | undefined, sections: Record<string, string[]>][] = [
    [undefined, { General: ["objective", "name", "diagramKind", "lineShape", "customFields"], ...notes }],
    ["api", { Technology: ["stack", "kind", "repository"], Requirements: ["requirements"], ...notes, General: ["name", "status", "project", "customFields"] }],
    [
      "e",
      {
        Contract: ["protocol", "input", "output", "errors", "authentication", "serving", "sla", "fallback"],
        Requirements: ["requirements"],
        ...notes,
        General: ["name", "status", "customFields"],
      },
    ],
    ["c", { "What it does": ["responsibility", "kind"], ...notes, General: ["name", "status", "customFields"] }],
    ["t", { Contract: ["description", "input", "output"], ...notes, General: ["name", "status", "customFields"] }],
    [
      "m",
      {
        Model: ["task", "modelType", "version", "input", "output", "latency", "targetCost"],
        ...notes,
        General: ["name", "status", "customFields"],
      },
    ],
    ["tr", { Training: ["trigger", "inputData", "outputArtifact"], ...notes, General: ["name", "status", "customFields"] }],
    ["ev", { Evaluation: ["metric", "promotionThreshold", "evaluationSet"], ...notes, General: ["name", "status", "customFields"] }],
    ["mo", { Monitoring: ["measures", "threshold", "action"], ...notes, General: ["name", "status", "customFields"] }],
    ["ll", { LLM: ["model", "parameters"], ...notes, General: ["name", "status", "customFields"] }],
    ["pr", { Prompt: ["version", "text"], ...notes, General: ["name", "status", "customFields"] }],
    ["d", { Data: ["technology", "entities"], ...notes, General: ["name", "status", "customFields"] }],
    ["q", { Data: ["technology", "topics", "owner"], ...notes, General: ["name", "status", "project", "customFields"] }],
    ["ds", { Data: ["schema", "updateFrequency", "pii", "owner"], ...notes, General: ["name", "status", "project", "customFields"] }],
    ["reg", { Registry: ["stages", "promotionRule", "owner"], ...notes, General: ["name", "status", "project", "customFields"] }],
    ["vs", { Vectors: ["embedding", "chunking", "topK", "owner"], ...notes, General: ["name", "status", "project", "customFields"] }],
    ["tb", { Data: ["columns", "source", "owner"], ...notes, General: ["name", "status", "project", "customFields"] }],
    [
      "r",
      {
        Contract: ["protocol", "sync"],
        Behavior: ["timeout", "onFailure", "scenarios"],
        Ends: ["from", "to", "endpoint"],
        ...notes,
        General: ["customFields"],
      },
    ],
    ["s", { "What it says": ["text", "shape", "project"] }],
    ["f", { Flow: ["label", "from", "to"] }],
    ["p", { General: ["name"] }],
  ];
  for (const [id, sections] of expected) {
    if (id) await select(page, id);
    await expect.poll(sectionsOf, { message: id ?? "diagram" }).toEqual(sections);
  }
});

test("a section can be closed, stays so for other boxes, and says how many decisions are open in it", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, "get-order");
  expect(await toggle(page, "Contract").getAttribute("aria-label")).toBe("Contract, 1 open decision");
  expect(await toggle(page, "Requirements").getAttribute("aria-label")).toBe("Requirements");
  await toggle(page, "Contract").click();
  expect(await toggle(page, "Contract").getAttribute("aria-expanded")).toBe("false");
  expect(await fields(page).getByLabel("Errors", { exact: true }).isVisible()).toBe(false);
  await toggle(page, "Contract").getByText("1 open").waitFor(); // For the eyes too.

  await select(page, "create-order");
  expect(await fields(page).getByLabel("Protocol", { exact: true }).isVisible()).toBe(false);
  await fields(page).getByLabel("Requirements 1 name", { exact: true }).waitFor();

  // F4 goes to the first field, and so opens its section.
  await page.keyboard.press("F4");
  await expect.poll(() => focused(page)).toBe("Protocol");
});

test("an open decision opens the section of its field", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, "get-order");
  for (const name of ["Contract", "Notes and questions"]) await toggle(page, name).click();
  await openDecisions(page);
  await page.getByRole("button", { name: /error responses not defined$/ }).click();
  await expect.poll(() => focused(page)).toBe("Errors");
  await page.getByRole("button", { name: /^Author's question about/ }).click();
  await expect.poll(() => focused(page)).toBe("Questions 1");
});

test("a value that was refused is still in sight when its section is closed", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, "stock-api");
  const name = fields(page).getByLabel("Name", { exact: true });
  await name.fill("Orders API");
  await page.keyboard.press("Enter");
  await expect.poll(() => name.getAttribute("aria-invalid")).toBe("true");
  await toggle(page, "General").click();
  await fields(page).getByRole("button", { name: "name of system stock-api" }).click();
  await expect.poll(() => focused(page)).toBe("Name");
  expect(await name.inputValue()).toBe("Orders API");
  await fields(page).getByRole("button", { name: "Discard Name" }).click();
  expect(await name.inputValue()).toBe("stock-api");
});

test("a mark says if an entry is required, optional or not decided, and a click changes it", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, "create-order");
  const mark = fields(page).getByRole("button", { name: "Input 3 required", exact: true });
  const state = async () => [await mark.innerText(), await mark.getAttribute("aria-pressed")];
  expect(await state()).toEqual(["optional", "false"]);
  await mark.click();
  expect(await state()).toEqual(["required?", "mixed"]);
  await mark.click();
  expect(await state()).toEqual(["required", "true"]);
  await page.keyboard.press("Space");
  expect(await state()).toEqual(["optional", "false"]);
  await page.keyboard.press("Enter");
  // As every list, it is one change, saved when the author leaves it.
  expect(endpointIn(folder).input[2]).toEqual({ name: "coupon", type: "string", required: false });
  await fields(page).getByLabel("Protocol", { exact: true }).focus();
  await expect.poll(() => endpointIn(folder).input[2]).toEqual({ name: "coupon", type: "string" });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(state).toEqual(["optional", "false"]);
  expect(readFileSync(join(folder, "orders.boxspec.json"), "utf8")).toBe(ordersText);
});

test("a note is a second line of its entry, only where there is one or the author asks for it", async () => {
  const folder = ordersFolder();
  const { page } = await openCanvas(folder);
  await select(page, "create-order");
  const note = (entry: number) => fields(page).getByRole("textbox", { name: `Input ${entry} note`, exact: true });
  expect(await note(2).inputValue()).toBe("mínimo 1");
  expect(await note(1).count()).toBe(0);
  await fields(page).getByRole("button", { name: "Add note to Input 1", exact: true }).click();
  await expect.poll(() => focused(page)).toBe("Input 1 note");
  await page.keyboard.type("do catálogo");
  // Emptied while it is being typed, it does not go away under the hands of the author.
  await note(2).fill("");
  expect(await note(2).count()).toBe(1);
  await fields(page).getByLabel("Protocol", { exact: true }).focus();
  await expect.poll(() => endpointIn(folder).input.map((entry: { note?: string }) => entry.note)).toEqual(["do catálogo", undefined, undefined]);
  await select(page, "get-order");
  await select(page, "create-order");
  expect(await note(2).count()).toBe(0);
});

test("what is decided, what is empty and what is open can be told apart without color", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, "get-order");
  const field = (name: string) => fields(page).locator(`[data-field="${name}"]`);
  await field("errors").getByText("to decide").waitFor();
  expect(await field("authentication").getByText("to decide").count()).toBe(0);
  expect(await field("requirements").getByText("to decide").count()).toBe(0); // Empty, and nobody needs it.
  await fields(page).getByLabel("Errors", { exact: true }).fill("404: pedido desconhecido");
  await page.keyboard.press("Tab");
  await field("errors").getByText("to decide").waitFor({ state: "detached" });
  // The code and what it means, as they are in the text.
  await field("errors").locator(".line-code").getByText("404", { exact: true }).waitFor();
  expect(await fields(page).getByLabel("Errors", { exact: true }).inputValue()).toBe("404: pedido desconhecido");
  await select(page, "health");
  await field("input").getByText("Does not apply").waitFor();
});

test("a note that was asked for leaves with its entry", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, "create-order");
  await fields(page).getByRole("button", { name: "Add note to Input 1", exact: true }).click();
  await expect.poll(() => focused(page)).toBe("Input 1 note");
  await fields(page).getByRole("button", { name: "Delete Input 1", exact: true }).click();
  await fields(page).getByRole("button", { name: "Delete Input 1", exact: true }).click();
  expect(await fields(page).getByLabel("Input 1 name", { exact: true }).inputValue()).toBe("coupon");
  expect(await fields(page).getByLabel("Input 1 note", { exact: true }).count()).toBe(0);
});

test("any line of a long list can be clicked", async () => {
  const { page } = await openCanvas(ordersFolder());
  await select(page, "create-order");
  const errors = fields(page).getByLabel("Errors", { exact: true });
  await errors.fill(Array.from({ length: 20 }, (_, index) => `${400 + index}: reason ${index}`).join("\n"));
  await fields(page).getByLabel("Protocol", { exact: true }).focus();
  const line = fields(page).locator(".line-code").getByText("417", { exact: true });
  await line.scrollIntoViewIfNeeded();
  const { x, y, height } = (await line.boundingBox())!;
  await page.mouse.click(x + 5, y + height / 2);
  await expect.poll(() => focused(page)).toBe("Errors");
});
