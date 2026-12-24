import { expect, test } from "vitest";
import { block, boxspec, exportedFiles, tempFolder, writeDiagram } from "./cli.js";

const custom = (name: string, value = `valor *de* ${name}`) => ({ customFields: [{ name, value }] });

test("every element accepts custom fields, shown with the name and value the author wrote", () => {
  const files = exportedFiles({
    ...custom("Patrocínio"),
    elements: [
      {
        id: "a",
        type: "system",
        name: "Shop",
        ...custom("Dono (time)"),
        items: [
          { id: "a1", type: "component", name: "Cart", ...custom("Algoritmo") },
          { id: "a2", type: "endpoint", name: "POST /cart", ...custom("Rate limit", "10/s"), notes: ["só web"] },
        ],
      },
      {
        id: "b",
        type: "system",
        name: "Orders",
        items: [
          { id: "b1", type: "endpoint", name: "GET /orders", ...custom("Paginação", "cursor\n## Build") },
          { id: "b2", type: "tool", name: "find", ...custom("Custo") },
        ],
      },
    ],
    relations: [
      { id: "r1", from: "a1", to: "b1", ...custom("Retentativas", "3") },
      { id: "r2", from: "a", to: "b2" },
      { id: "r3", from: "a2", to: "a1", ...custom("Cache", "não\nusar") },
    ],
  });
  const { "overview.md": overview, "systems/shop.md": shop, "systems/orders.md": orders } = files;

  expect(overview).toContain('"Open decisions".\n\n- Custom field "Patrocínio": valor *de* Patrocínio\n\n## Systems');
  expect(shop).toContain(`\n- Relations: Orders find\n- Custom field "Dono (time)": valor *de* Dono (time)\n\n## Build`);
  expect(block(shop, "### Cart")).toBe(`### Cart\n- Relations: Orders GET /orders\n- Custom field "Algoritmo": valor *de* Algoritmo`);
  expect(block(shop, "### POST /cart")).toBe(
    [
      "### POST /cart",
      "- Protocol: HTTP",
      "- Relations: Cart",
      '- Custom field "Cache" for Cart:',
      "",
      "```text",
      "não",
      "usar",
      "```",
      "",
      '- Custom field "Rate limit": 10/s',
      "- Business note: só web",
    ].join("\n"),
  );
  const pagination = '- Custom field "Paginação":\n\n```text\ncursor\n## Build\n```\n';
  expect(orders).toContain(`### GET /orders\n- Protocol: HTTP\n${pagination}\n### find`);
  expect(block(orders, "### find")).toBe(`### find\n- Type: tool\n- Used by: Shop\n- Custom field "Custo": valor *de* Custo`);

  for (const content of [overview, shop, orders]) {
    expect(content).toContain(
      `### Shop Cart -> Orders GET /orders\n- Protocol: HTTP\n- Custom field "Retentativas": 3\n${pagination}\n###`,
    );
    expect(block(content, "### Shop -> Orders find")).toBe(
      '### Shop -> Orders find\n- Used by: Shop\n- Type: tool\n- Custom field "Custo": valor *de* Custo',
    );
  }
});

test("a mistyped field is still an error, and the message offers customFields", () => {
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Test",
    elements: [
      {
        id: "a",
        type: "system",
        name: "Shop",
        stak: "Go",
        customFields: [{ name: "Dono" }, { name: "a\nb", value: "x" }, { name: "Custo", value: "1", nota: "y" }],
        items: [{ id: "t", type: "tool", name: "find", requirements: [], customFields: { Dono: "ana" } }],
      },
    ],
  });
  const { status, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect(status).toBe(1);
  expect(stderr.split("\n").map((line) => line.replace(/^\S+ /, ""))).toEqual([
    "elements[0].stak: Unknown field. Remove it or use one of: id, name, status, customFields, notes, questions, type, project, kind, stack, repository, requirements, items.",
    'elements[0].customFields[0].value: Required field is missing. Add "value" as text.',
    'elements[0].customFields[1].name: This must be a single line. Remove the line breaks; longer text can go in "notes".',
    "elements[0].customFields[2].nota: Unknown field. Remove it or use one of: name, value.",
    "elements[0].items[0].requirements: Unknown field. Remove it or use one of: id, name, status, customFields, notes, questions, type, description, input, output.",
    "elements[0].items[0].customFields: This must be a list, but it is an object. Change it to a list.",
    "",
    "errors found.",
    "",
  ]);
});

test("a custom field cannot pass for a field of the format, nor for a section", () => {
  const files = exportedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Shop",
        items: [
          {
            id: "e",
            type: "endpoint",
            name: "GET /",
            authentication: "API key",
            customFields: [...custom("Authentication", "none").customFields, ...custom("## Build", "x").customFields],
          },
        ],
      },
    ],
  });
  expect(block(files["systems/shop.md"], "### GET /")).toBe(
    [
      "### GET /",
      "- Protocol: HTTP",
      "- Authentication: API key",
      '- Custom field "Authentication": none',
      '- Custom field "## Build": x',
    ].join("\n"),
  );
});
