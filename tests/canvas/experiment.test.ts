import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { tempFolder, writeDiagram } from "../cli.js";
import { drawingFitted, newPage, openCanvas, serveCanvas } from "./canvas.js";

const palette = (page: Page) => page.getByRole("region", { name: "Shapes" });
const shape = (page: Page, name: string) => palette(page).getByRole("button", { name, exact: true });
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const edge = (page: Page, id: string) => page.locator(`.react-flow__edge[data-id="${id}"]`);
const textIn = (folder: string) => readFileSync(join(folder, "test.boxspec.json"), "utf8");

const ARCHITECTURE = [
  "Rectangle",
  "Circle",
  "Triangle",
  "Diamond",
  "Project",
  "API",
  "Worker",
  "DAG",
  "Frontend",
  "Agent",
  "System",
  "Database",
  "Queue",
  "Table",
  "Dataset / feature store",
  "Model registry",
  "Vector store",
  "Model",
  "Training",
  "Evaluation",
  "Monitoring",
  "LLM",
  "Prompt",
  "Endpoint",
  "Tool",
  "Component",
];

const EXPERIMENT = [
  "Hypothesis",
  "Premises",
  "Data",
  "Baseline",
  "Variant",
  "Metric",
  "Protocol",
  "Decision criterion",
  "Result",
];

const GENERIC = ["Rectangle", "Circle", "Triangle", "Diamond", "Project"];

const boxes = [
  { id: "h", type: "hypothesis", name: "SMOTE raises AP", statement: "SMOTE raises AP." },
  { id: "p", type: "premises", name: "Premises" },
  { id: "d", type: "data", name: "Credit default", source: "UCI" },
  { id: "b", type: "baseline", name: "Original data", current: "same model" },
  { id: "v", type: "variant", name: "SMOTE", change: "balance the fold" },
  { id: "m", type: "metric", name: "Metrics", primary: "AP" },
  { id: "pr", type: "protocol", name: "Protocol", seeds: "42" },
  {
    id: "c",
    type: "decisionCriterion",
    name: "Decision criterion",
    rule: "AP gap entirely above +0.01 on the frozen set, with no guardrail drop",
  },
  { id: "r", type: "result", name: "Result" },
  { id: "ship", type: "variant", name: "Ship SMOTE", change: "promote SMOTE" },
  { id: "keep", type: "variant", name: "Keep baseline", change: "keep the original model" },
  { id: "more", type: "variant", name: "Collect more", change: "repeat with more data" },
];

const branches = [
  { id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC ≥ 0,85" },
  { id: "no", from: "c", to: "keep", verdict: "refuta" },
  { id: "maybe", from: "c", to: "more", verdict: "inconclusivo" },
];

const experiment = (extra: object = {}) => ({
  formatVersion: 1,
  name: "Test",
  diagramKind: "experiment",
  elements: boxes,
  relations: branches,
  ...extra,
});

async function openDiagram(diagram: object) {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const { page } = await openCanvas(folder, "test.boxspec.json");
  return { folder, page };
}

test("an architecture drawing keeps the current palette, without the Experiment group", async () => {
  const { page } = await openDiagram({
    formatVersion: 1,
    name: "Test",
    elements: [{ id: "shop", type: "system", name: "shop" }],
  });
  expect(await palette(page).locator(".shape").allInnerTexts()).toEqual(ARCHITECTURE);
  expect(await palette(page).getByRole("region", { name: "Experiment" }).count()).toBe(0);
  expect(await palette(page).getByRole("region", { name: "ML / MLOps" }).count()).toBe(1);
  const titles = await palette(page)
    .locator("section[aria-label]")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  expect(titles[0]).toBe("Generic");
});

test("an experiment drawing shows only the Experiment group of nine types", async () => {
  const { page } = await openDiagram(experiment());
  const group = palette(page).getByRole("region", { name: "Experiment" });
  await group.waitFor();
  expect(await group.locator(".shape").allInnerTexts()).toEqual(EXPERIMENT);
  expect(await palette(page).getByRole("region", { name: "Systems" }).count()).toBe(0);
  expect(await palette(page).getByRole("region", { name: "ML / MLOps" }).count()).toBe(0);
  expect(await palette(page).getByRole("region", { name: "Generic" }).locator(".shape").allInnerTexts()).toEqual(GENERIC);
  const titles = await palette(page)
    .locator("section[aria-label]")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  expect(titles).toEqual(["Generic", "Experiment"]);
});

test("the selector at the top switches the palette and writes diagramKind", async () => {
  const { folder, page } = await openDiagram({ formatVersion: 1, name: "Test", elements: [] });
  const kind = page.getByRole("banner").getByRole("combobox", { name: "Diagram kind" });
  await kind.waitFor();
  expect(await kind.inputValue()).toBe("architecture");
  await kind.selectOption("experiment");
  await palette(page).getByRole("region", { name: "Experiment" }).waitFor();
  await expect.poll(() => JSON.parse(textIn(folder)).diagramKind).toBe("experiment");
  expect(await palette(page).locator(".shape").allInnerTexts()).toEqual([...GENERIC, ...EXPERIMENT]);

  await kind.selectOption("architecture");
  await palette(page).getByRole("region", { name: "ML / MLOps" }).waitFor();
  await expect.poll(() => JSON.parse(textIn(folder)).diagramKind).toBe("architecture");
});

test("the selector at the top says why a drawing with boxes keeps its kind", async () => {
  const { folder, page } = await openDiagram({
    formatVersion: 1,
    name: "Test",
    elements: [{ id: "shop", type: "system", name: "shop" }],
  });
  const before = textIn(folder);
  const kind = page.getByRole("banner").getByRole("combobox", { name: "Diagram kind" });
  await kind.selectOption("experiment");
  const why = page.getByRole("alert").getByText("This diagram already has architecture boxes, and one diagram cannot have both kinds.");
  await why.waitFor();
  expect(await kind.inputValue()).toBe("architecture");
  expect(textIn(folder)).toBe(before);

  const other = await openDiagram(experiment());
  await other.page.getByRole("banner").getByRole("combobox", { name: "Diagram kind" }).selectOption("architecture");
  await other.page.getByRole("alert").getByText("This diagram already has experiment boxes").waitFor();
});

test("each experiment type has its own drawing, not the placeholder rectangle", async () => {
  const { page } = await openDiagram(experiment());
  const drawingOf = async (id: string) => {
    const icon = node(page, id).getByRole("img");
    return { name: await icon.getAttribute("aria-label"), icon: await icon.innerHTML(), look: await icon.getAttribute("class") };
  };
  const ids = ["h", "p", "d", "b", "v", "m", "pr", "c", "r"] as const;
  const drawn = await Promise.all(ids.map(drawingOf));
  expect(drawn.map(({ name }) => name)).toEqual(EXPERIMENT);
  expect(new Set(drawn.map(({ icon }) => icon)).size).toBe(9);
  const rectangle = await shape(page, "Rectangle").locator("svg").innerHTML();
  expect(drawn.every(({ icon }) => icon !== rectangle)).toBe(true);
  expect(drawn.filter(({ name }) => name !== "Decision criterion").every(({ look }) => look?.includes("solid"))).toBe(true);
  expect(drawn.find(({ name }) => name === "Decision criterion")!.look).toContain("plain");

  const paletteIcons = await Promise.all(EXPERIMENT.map(async (name) => shape(page, name).locator("svg").innerHTML()));
  expect(paletteIcons).toEqual(drawn.map(({ icon }) => icon));
});

test("the decision criterion is a diamond of its own type, with the label and two lines of the rule", async () => {
  const long =
    "Promote only if AUC is at least 0.85 on the frozen evaluation set, no guardrail drops more than 1 pp, and the lift over baseline is at least the minimum effect of interest.";
  const { page } = await openDiagram(
    experiment({
      elements: boxes.map((box) => (box.id === "c" ? { ...box, rule: long } : box)),
    }),
  );
  const criterion = node(page, "c");
  await criterion.waitFor();
  expect(await criterion.getAttribute("aria-roledescription")).toBe("decision criterion");
  const outline = await criterion.locator(".outline .body").getAttribute("d");
  expect(outline).toMatch(/^M[\d.]+ 0L/);
  await criterion.getByText("Decision criterion", { exact: true }).waitFor();
  const lines = (await criterion.locator(".criterion-text").innerText()).trim().split("\n");
  expect(lines.length).toBeLessThanOrEqual(2);
  expect(lines.join(" ")).not.toBe(long);
  await criterion.focus();
  expect(await page.getByRole("complementary").getByLabel("Rule", { exact: true }).inputValue()).toBe(long);

  const generic = await openDiagram({
    formatVersion: 1,
    name: "Test",
    elements: [],
    shapes: [{ id: "ask", shape: "diamond", text: "tem estoque?" }],
  });
  await generic.page.getByRole("group", { name: "Diamond tem estoque?", exact: true }).waitFor();
  expect(await generic.page.locator(".generic.diamond").count()).toBe(1);
  expect(await generic.page.getByText("Decision criterion").count()).toBe(0);
});

test("a branch arrow shows the Portuguese verdict, the condition, and a style that does not need color", async () => {
  const { page } = await openDiagram(experiment());
  await page.locator(".arrow-text").filter({ hasText: "confirma: AUC ≥ 0,85" }).waitFor();
  await page.locator(".arrow-text").filter({ hasText: "refuta" }).waitFor();
  await page.locator(".arrow-text").filter({ hasText: "inconclusivo" }).waitFor();

  expect(await edge(page, "yes").locator(".arrow").getAttribute("data-verdict")).toBe("confirma");
  expect(await edge(page, "no").locator(".arrow").getAttribute("data-verdict")).toBe("refuta");
  expect(await edge(page, "maybe").locator(".arrow").getAttribute("data-verdict")).toBe("inconclusivo");

  const dashOf = (id: string) =>
    edge(page, id)
      .locator(".react-flow__edge-path")
      .evaluate((path) => getComputedStyle(path).strokeDasharray);
  expect(["none", "0px", ""].includes(await dashOf("yes")) || (await dashOf("yes")) === "none").toBe(true);
  expect(await dashOf("no")).not.toBe(await dashOf("yes"));
  expect(await dashOf("maybe")).not.toBe(await dashOf("yes"));
  expect(await dashOf("no")).not.toBe(await dashOf("maybe"));

  expect(await page.locator(".arrow-text").filter({ hasText: "confirma: AUC ≥ 0,85" }).locator(".verdict-glyph").innerText()).toBe("✓");
  expect(await page.locator(".arrow-text").filter({ hasText: "refuta" }).locator(".verdict-glyph").innerText()).toBe("×");
  expect(await page.locator(".arrow-text").filter({ hasText: "inconclusivo" }).locator(".verdict-glyph").innerText()).toBe("?");
});

test("a missing verdict marks the decision criterion and a filled result, and an empty result stays unmarked", async () => {
  const { page } = await openDiagram(
    experiment({
      elements: [...boxes.filter(({ id }) => id !== "r"), { id: "r", type: "result", name: "Result", value: "0.87" }],
      relations: [
        { id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC ≥ 0,85" },
        { id: "no", from: "c", to: "keep", verdict: "refuta" },
      ],
    }),
  );
  const mark = (id: string) => node(page, id).locator(".missing-verdict");
  await mark("c").waitFor();
  expect(await mark("c").getAttribute("title")).toBe("falta: inconclusivo");
  await mark("r").waitFor();
  expect(await mark("r").getAttribute("title")).toBe("falta: confirma, refuta, inconclusivo");

  const empty = await openDiagram(experiment());
  expect(await empty.page.locator('.react-flow__node[data-id="r"] .missing-verdict').count()).toBe(0);
});

test("an experiment drawing uses experiment wording in the shapes hint, fields hint and quick-text placeholder", async () => {
  const { page } = await openDiagram(experiment());
  expect(await page.locator("#shapes-hint").innerText()).toBe(
    "Drag a shape to the drawing. A click adds it to what is selected.",
  );
  const hint = page.getByRole("complementary").locator(".hint");
  await hint.waitFor();
  expect(await hint.innerText()).toBe(
    "Select a box or an arrow to change it. Drag a box to move it, or the dot on any box to link it.",
  );
  expect(await page.getByRole("textbox", { name: "Quick text for the drawing" }).getAttribute("placeholder")).toBe(
    "Quick text, such as baseline: logistic regression",
  );

  const architecture = await openDiagram({
    formatVersion: 1,
    name: "Test",
    elements: [{ id: "shop", type: "system", name: "shop" }],
  });
  expect(await architecture.page.locator("#shapes-hint").innerText()).toBe(
    "Drag a shape to the drawing or into a system. A click adds it to what is selected.",
  );
  expect(await architecture.page.getByRole("complementary").locator(".hint").innerText()).toBe(
    "Select a box or an arrow to change it. Drag a system, shared resource or generic shape to move it, or the dot on any box to link it.",
  );
  expect(await architecture.page.getByRole("textbox", { name: "Quick text for the drawing" }).getAttribute("placeholder")).toBe(
    "Quick text, such as orders-api: Python, FastAPI",
  );
});

test("the status bar of an experiment drawing counts boxes, not shared resources", async () => {
  const { page } = await openDiagram(experiment());
  const about = page.locator(".file");
  await about.waitFor();
  expect(await about.getAttribute("title")).toBe("test.boxspec.json · 12 boxes, 3 relations");
  expect(await about.innerText()).not.toMatch(/shared resource/);

  const architecture = await openDiagram({
    formatVersion: 1,
    name: "Test",
    elements: [
      { id: "shop", type: "system", name: "shop" },
      { id: "rates", type: "database", name: "rates" },
    ],
    relations: [{ id: "reads", from: "shop", to: "rates" }],
  });
  expect(await architecture.page.locator(".file").getAttribute("title")).toBe(
    "test.boxspec.json · 1 system, 1 shared resource, 1 relation",
  );
});

test("branch labels stay readable below 70% zoom and do not cover the boxes", async () => {
  const { page } = await openDiagram(experiment());
  const label = page.locator(".arrow-text").filter({ hasText: "confirma: AUC ≥ 0,85" });
  await label.waitFor();
  await page.getByRole("button", { name: /Zoom \d+%. Go to 100%/ }).click();
  await expect.poll(() => page.locator(".zoom-level").innerText()).toBe("100%");
  const atFull = (await label.boundingBox())!;
  expect(atFull.height).toBeGreaterThan(14);

  const zoomOut = page.getByRole("button", { name: "Zoom Out" });
  const zoomShown = async () => Number.parseInt(await page.getByRole("button", { name: /Zoom \d+%/ }).innerText(), 10);
  while ((await zoomShown()) > 50) await zoomOut.click();
  await expect.poll(zoomShown).toBeLessThanOrEqual(50);
  expect(await zoomShown()).toBeLessThan(70);

  await expect.poll(async () => (await label.boundingBox())?.height ?? 0).toBeGreaterThan(atFull.height * 0.9);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const labels = [...document.querySelectorAll(".arrow-text")].filter(
          (one) => getComputedStyle(one).visibility !== "hidden",
        );
        const boxes = [...document.querySelectorAll(".react-flow__node")];
        const covers = (a: DOMRect, b: DOMRect) =>
          a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        return (
          labels.length > 0 &&
          labels.every((label) => boxes.every((box) => !covers(label.getBoundingClientRect(), box.getBoundingClientRect())))
        );
      }),
    )
    .toBe(true);
});

test("a duplicate verdict uses the validation-error style on the box and the offending arrows", async () => {
  const folder = tempFolder();
  writeDiagram(
    folder,
    experiment({
      relations: [
        { id: "yes", from: "c", to: "ship", verdict: "confirma", condition: "AUC ≥ 0,85" },
        { id: "again", from: "c", to: "keep", verdict: "confirma", condition: "lift ≥ 2 pp" },
        { id: "maybe", from: "c", to: "more", verdict: "inconclusivo" },
      ],
    }),
  );
  const { url } = await serveCanvas(folder, "test.boxspec.json");
  const page = await newPage();
  await page.goto(url);
  await drawingFitted(page);
  await node(page, "c").waitFor();
  expect(await node(page, "c").locator(".duplicate-verdict").count()).toBeGreaterThan(0);
  expect(await edge(page, "yes").locator(".arrow.duplicate-verdict").count()).toBe(1);
  expect(await edge(page, "again").locator(".arrow.duplicate-verdict").count()).toBe(1);
  expect(await edge(page, "maybe").locator(".arrow.duplicate-verdict").count()).toBe(0);
});
