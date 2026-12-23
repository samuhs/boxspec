import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, filesIn, tempFolder, writeDiagram } from "./cli.js";

const header = '> Everything below is decided. Ask only about "Open decisions".';

function exportDiagram(diagram: object): Record<string, string> {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Shop", ...diagram });
  expect(boxspec(folder, "export", "test.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  return filesIn(join(folder, "export"));
}

test("the overview has the objective, the general business notes and the systems", () => {
  const files = exportDiagram({
    objective: "vender sem *furar* estoque",
    notes: ["só Brasil", "frete:\n## grátis"],
    elements: [
      { id: "a", type: "system", name: "Orders", stack: "FastAPI", repository: "shop" },
      { id: "b", type: "system", name: "Stock" },
    ],
  });
  expect(files["overview.md"]).toBe(
    [
      "# Shop",
      header,
      "",
      "- Objective: vender sem *furar* estoque",
      "- Business note: só Brasil",
      "- Business note:",
      "",
      "```text",
      "frete:",
      "## grátis",
      "```",
      "",
      "## Systems",
      "### Orders",
      "Status: build | Stack: FastAPI | Repo: shop",
      "",
      "### Stock",
      "Status: build",
      "",
    ].join("\n"),
  );
});

/** The block that starts with `heading`, up to the next heading. */
function block(content: string | undefined, heading: string): string | undefined {
  return content?.split(/\n+(?=##+ )/).find((part) => part.split("\n")[0] === heading)?.trimEnd();
}

test("a relation between whole systems shows its details in both systems and in the overview", () => {
  const files = exportDiagram({
    elements: [
      { id: "a", type: "system", name: "Orders" },
      { id: "b", type: "system", name: "Stock" },
      { id: "c", type: "system", name: "Mail" },
    ],
    relations: [
      {
        id: "r1",
        from: "a",
        to: "b",
        protocol: "gRPC",
        sync: true,
        timeout: "1 s",
        onFailure: "recusa o pedido",
        notes: ["só estoque físico"],
      },
      { id: "r2", from: "b", to: "c", sync: false },
      { id: "r3", from: "c", to: "a" },
    ],
  });
  const ordersToStock = [
    "### Orders -> Stock",
    "- Protocol: gRPC",
    "- Mode: sync",
    "- Timeout: 1 s",
    "- On failure: recusa o pedido",
    "- Business note: só estoque físico",
  ].join("\n");
  expect(files).toEqual({
    "systems/orders.md": `# Orders\n${header}\n\nStatus: build\n\n- Relations: Stock\n\n## Contracts\n${ordersToStock}\n\n### Mail -> Orders\n`,
    "systems/stock.md": `# Stock\n${header}\n\nStatus: build\n\n- Relations: Mail\n\n## Contracts\n${ordersToStock}\n\n### Stock -> Mail\n- Mode: async\n`,
    "systems/mail.md": `# Mail\n${header}\n\nStatus: build\n\n- Relations: Orders\n\n## Contracts\n### Stock -> Mail\n- Mode: async\n\n### Mail -> Orders\n`,
    "overview.md": [
      `# Shop\n${header}\n\n## Systems`,
      "### Orders\nStatus: build\n\n### Stock\nStatus: build\n\n### Mail\nStatus: build\n",
      "## Relations\n- Orders -> Stock\n- Stock -> Mail\n- Mail -> Orders\n",
      `## Contracts\n${ordersToStock}\n\n### Stock -> Mail\n- Mode: async\n\n### Mail -> Orders\n`,
    ].join("\n"),
  });
});

test("a relation between items carries the whole contract of the endpoint, equal everywhere", () => {
  const files = exportDiagram({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        items: [{ id: "a1", type: "component", name: "OrderService" }],
      },
      {
        id: "b",
        type: "system",
        name: "Stock",
        items: [
          {
            id: "b1",
            type: "endpoint",
            name: "GET /stock/{sku}",
            input: [{ name: "sku", type: "string", required: true, note: "sem hífen" }],
            output: [{ name: "available", type: "integer" }],
            errors: ["404: sku desconhecido"],
            authentication: "API key",
            notes: ["conta só\n# estoque físico"],
          },
          { id: "b2", type: "component", name: "Counter", responsibility: "conta itens" },
          { id: "b3", type: "endpoint", name: "Reserve", protocol: "gRPC" },
        ],
      },
    ],
    relations: [
      { id: "r1", from: "a1", to: "b1", timeout: "1 s", notes: ["sem cache"] },
      { id: "r2", from: "a", to: "b2" },
      { id: "r3", from: "a1", to: "b3" },
      { id: "r4", from: "b3", to: "a", protocol: "AMQP" },
      { id: "r5", from: "a", to: "b1", protocol: "HTTP/2" },
    ],
  });

  const contract = [
    "### Orders OrderService -> Stock GET /stock/{sku}",
    "- Protocol: HTTP",
    "- Timeout: 1 s",
    "- Business note: sem cache",
    "- Input:",
    "  - sku (string, required): sem hífen",
    "- Output: available (integer)",
    "- Errors:",
    "  - 404: sku desconhecido",
    "- Authentication: API key",
    "- Business note:",
    "",
    "```text",
    "conta só",
    "# estoque físico",
    "```",
  ].join("\n");
  for (const path of ["systems/orders.md", "systems/stock.md", "overview.md"]) {
    expect(files[path]).toContain(`\n${contract}\n\n###`);
    expect(block(files[path], "### Orders -> Stock Counter")).toBe(
      "### Orders -> Stock Counter\n- Responsibility: conta itens",
    );
    expect(block(files[path], "### Orders OrderService -> Stock Reserve")).toMatch(/\n- Protocol: gRPC$/);
    expect(block(files[path], "### Stock Reserve -> Orders")).toMatch(/\n- Protocol: AMQP$/);
    expect(block(files[path], "### Orders -> Stock GET /stock/{sku}")).toContain("\n- Protocol: HTTP/2\n");
  }
  expect(block(files["systems/orders.md"], "### OrderService")).toBe(
    "### OrderService\n- Relations: Stock GET /stock/{sku}; Stock Reserve",
  );
  expect(block(files["systems/stock.md"], "### Reserve")).toBe("### Reserve\n- Protocol: gRPC\n- Relations: Orders");
});

test("a relation inside one system shows its details there, and is not a contract", () => {
  const files = exportDiagram({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        items: [
          { id: "e", type: "endpoint", name: "POST /orders" },
          { id: "s", type: "component", name: "OrderService" },
          { id: "r", type: "component", name: "Rules" },
        ],
      },
    ],
    relations: [
      { id: "r1", from: "e", to: "s", notes: ["uma vez\npor pedido"] },
      { id: "r2", from: "e", to: "r", protocol: "SQL", sync: true, timeout: "2 s", onFailure: "tenta de novo" },
      { id: "r3", from: "a", to: "r", sync: false },
    ],
  });
  expect(files["systems/orders.md"]).toBe(
    [
      "# Orders",
      header,
      "",
      "Status: build",
      "",
      "- Relations: Rules (async)",
      "",
      "## Build",
      "### POST /orders",
      "- Protocol: HTTP",
      "- Relations: OrderService; Rules (SQL, sync, timeout 2 s, on failure: tenta de novo)",
      "- Business note for OrderService:",
      "",
      "```text",
      "uma vez",
      "por pedido",
      "```",
      "",
      "### OrderService",
      "",
      "### Rules",
      "",
    ].join("\n"),
  );
  expect(files["overview.md"]).toBe(`# Shop\n${header}\n\n## Systems\n### Orders\nStatus: build\n`);
});

test("two systems in the same repository, one of them called overview, get separate files", () => {
  const files = exportDiagram({
    elements: [
      { id: "a", type: "system", name: "Overview", repository: "shop" },
      { id: "b", type: "system", name: "Orders", repository: "shop" },
    ],
  });
  expect(files).toEqual({
    "systems/overview.md": `# Overview\n${header}\n\nStatus: build | Repo: shop\n`,
    "systems/orders.md": `# Orders\n${header}\n\nStatus: build | Repo: shop\n`,
    "overview.md": `# Shop\n${header}\n\n## Systems\n### Overview\nStatus: build | Repo: shop\n\n### Orders\nStatus: build | Repo: shop\n`,
  });
});
