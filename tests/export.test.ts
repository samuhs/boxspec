import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, decidedFiles, filesIn, header, ordersExample, ordersFolder, tempFolder, writeDiagram } from "./cli.js";

test("export writes the expected files for two systems and the overview", () => {
  const folder = ordersFolder();
  const result = boxspec(folder, "export", "orders.boxspec.json");
  expect(result).toEqual({
    status: 0,
    stdout:
      "Wrote export/boxspec-source.json\nWrote export/systems/orders-api.md\nWrote export/systems/stock-api.md\nWrote export/overview.md\nWrote export/integration.md\n",
    stderr: "",
  });
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(ordersExample, "export")));
});

function exportSystem(system: object): Record<string, string> {
  const files = decidedFiles({ elements: [{ id: "s", type: "system", ...system }] });
  return Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => path.startsWith("systems/"))
      .map(([path, content]) => [path.slice("systems/".length), content]),
  );
}

test("elements need only id, type and name", () => {
  const files = exportSystem({
    name: "api",
    items: [
      { id: "e", type: "endpoint", name: "GET /", input: [{ name: "page" }] },
      { id: "c", type: "component", name: "Worker" },
    ],
  });
  expect(files).toEqual({
    "api.md": `# api\n${header}\n\nStatus: build\n\n## Build\n### GET /\n- Protocol: HTTP\n- Input: page\n\n### Worker\n`,
  });
});

test("a one-line note keeps accents and Markdown characters", () => {
  const files = exportSystem({ name: "api", notes: ["  Não *cobrar* `frete` <b>| # [grátis](x) \\_ 🚚  "] });
  expect(files["api.md"]).toBe(
    `# api\n${header}\n\nStatus: build\n\n- Business note:   Não *cobrar* \`frete\` <b>| # [grátis](x) \\_ 🚚  \n`,
  );
});

test("a note with several lines is fenced, so it stays intact and cannot add sections", () => {
  const files = exportSystem({
    name: "api",
    notes: ["Regras:\n\n## Build\n```sql\n  select 1\n```", "depois"],
    items: [{ id: "c", type: "component", name: "Worker", responsibility: "lê\ngrava" }],
  });
  expect(files["api.md"]).toBe(
    [
      "# api",
      header,
      "",
      "Status: build",
      "",
      "- Business note:",
      "",
      "````text",
      "Regras:",
      "",
      "## Build",
      "```sql",
      "  select 1",
      "```",
      "````",
      "",
      "- Business note: depois",
      "",
      "## Build",
      "### Worker",
      "- Responsibility:",
      "",
      "```text",
      "lê",
      "grava",
      "```",
      "",
    ].join("\n"),
  );
});

test("the file name comes from the system name and stays inside the export folder", () => {
  expect(Object.keys(exportSystem({ name: "../Serviço de Pedidos / v2" }))).toEqual(["servico-de-pedidos-v2.md"]);
  expect(Object.keys(exportSystem({ name: "注文が हिन्दी" }))).toEqual(["注文が-हिन्दी.md"]);
});

test("exporting twice gives identical files", () => {
  const folder = ordersFolder();
  boxspec(folder, "export", "orders.boxspec.json");
  const first = filesIn(folder);
  boxspec(folder, "export", "orders.boxspec.json");
  expect(filesIn(folder)).toEqual(first);
});

test("visual positions do not change the export", () => {
  const folder = ordersFolder();
  const path = join(folder, "orders.boxspec.json");
  const diagram = JSON.parse(readFileSync(path, "utf8"));
  diagram.layout = { "order-service": { x: -999, y: 1 } };
  writeFileSync(path, JSON.stringify(diagram));
  expect(boxspec(folder, "export", "orders.boxspec.json").status).toBe(0);
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(ordersExample, "export")));
});

test("the diagram can be in any folder, and the export goes next to it", () => {
  const folder = ordersFolder();
  const elsewhere = join(folder, "elsewhere");
  mkdirSync(elsewhere);
  expect(boxspec(elsewhere, "validate", "../orders.boxspec.json").status).toBe(0);
  const result = boxspec(elsewhere, "export", join(folder, "orders.boxspec.json"));
  expect(result.status).toBe(0);
  expect(filesIn(elsewhere)).toEqual({});
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(ordersExample, "export")));
});

test("a diagram without systems says that there is nothing to export", () => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [] });
  const result = boxspec(folder, "export", "test.boxspec.json");
  expect(result).toEqual({ status: 0, stdout: "The diagram has no systems. Nothing was exported.\n", stderr: "" });
});

test("the file of a system that is no longer exported is kept, with a warning", () => {
  const folder = tempFolder();
  const system = (id: string, name: string) => ({ id, type: "system", name });
  const write = (...elements: object[]) => writeDiagram(folder, { formatVersion: 1, name: "Test", elements });
  write(system("a", "orders"), system("b", "stock"));
  boxspec(folder, "export", "test.boxspec.json");
  writeFileSync(join(folder, "export", "systems", "notes.txt"), "do autor");
  const before = filesIn(join(folder, "export"));
  const warning = (path: string) =>
    `Warning: ${path} is not part of this export and was kept as it was. Delete it if you no longer need it.\n`;

  write(system("a", "orders"));
  expect(boxspec(folder, "export", "test.boxspec.json")).toEqual({
    status: 0,
    stdout: "Wrote export/systems/orders.md\nWrote export/overview.md\n",
    stderr: warning("export/systems/stock.md"),
  });
  const after = filesIn(join(folder, "export"));
  expect(after["systems/stock.md"]).toBe(before["systems/stock.md"]);
  expect(Object.keys(after)).toEqual(Object.keys(before));

  write();
  expect(boxspec(folder, "export", "test.boxspec.json")).toEqual({
    status: 0,
    stdout: "The diagram has no systems. Nothing was exported.\n",
    stderr: ["export/overview.md", "export/systems/orders.md", "export/systems/stock.md"].map(warning).join(""),
  });
  expect(filesIn(join(folder, "export"))).toEqual(after);
});

test("an export that stops halfway says what it wrote before the problem", () => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [{ id: "a", type: "system", name: "orders" }] });
  mkdirSync(join(folder, "export", "overview.md"), { recursive: true });
  expect(boxspec(folder, "export", "test.boxspec.json")).toEqual({
    status: 1,
    stdout: "Wrote export/boxspec-source.json\nWrote export/systems/orders.md\n",
    stderr: "Cannot write export/overview.md: it is a folder. Pass the path of a file.\n",
  });
});
