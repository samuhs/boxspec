import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, header, tempFolder, writeDiagram } from "./cli.js";

const orders = {
  id: "orders",
  type: "system",
  name: "orders-api",
  stack: "FastAPI",
  repository: "orders-api",
  requirements: [{ name: "p95", value: "300 ms" }],
  items: [{ id: "service", type: "component", name: "OrderService" }],
};
const stock = {
  id: "stock",
  type: "system",
  name: "stock-api",
  status: "change",
  stack: "Go",
  items: [
    {
      id: "get-stock",
      type: "endpoint",
      name: "GET /stock/{sku}",
      input: [{ name: "sku", type: "string", required: true }],
      output: [{ name: "available", type: "integer", required: true }],
      errors: ["404: sku desconhecido"],
      authentication: "API key",
    },
  ],
};
const readsStock = { id: "reads-stock", from: "service", to: "get-stock", timeout: "1 s", onFailure: "recusa com 503" };
const scenarios = ["sku com estoque: pedido criado", "stock-api fora do ar: pedido recusado com 503"];
const readsStockTitle = "### orders-api OrderService -> stock-api GET /stock/{sku}";

test("the integration text has both sides, the contract and the scenarios", () => {
  const files = exportedFiles({
    objective: "vender sem prometer o que não há",
    elements: [orders, stock],
    relations: [{ ...readsStock, scenarios }],
  });
  const contract = [
    readsStockTitle,
    "- Protocol: HTTP",
    "- Timeout: 1 s",
    "- On failure: recusa com 503",
    "- Input: sku (string, required)",
    "- Output: available (integer, required)",
    "- Errors:",
    "  - 404: sku desconhecido",
    "- Authentication: API key",
  ].join("\n");
  expect(block(files["overview.md"], readsStockTitle)).toBe(contract);
  expect(files["integration.md"]).toBe(
    [
      "# Test: integration",
      header,
      "",
      "- Objective: vender sem prometer o que não há",
      "",
      "## Systems",
      "### orders-api",
      "Status: build | Stack: FastAPI | Repo: orders-api",
      "Requirements: p95 300 ms",
      "",
      "### stock-api",
      "Status: change | Stack: Go",
      "",
      "## Integrations",
      contract,
      "- Scenarios:",
      "  - sku com estoque: pedido criado",
      "  - stock-api fora do ar: pedido recusado com 503",
      "",
    ].join("\n"),
  );
});

test("only what the integrations link is listed", () => {
  const files = exportedFiles({
    elements: [
      orders,
      {
        id: "gateway",
        type: "system",
        name: "payment-gateway",
        status: "existing",
        notes: ["serviço de terceiros, cobra por chamada"],
        items: [
          { id: "charge", type: "endpoint", name: "POST /charges" },
          { id: "refund", type: "endpoint", name: "POST /refunds" },
        ],
      },
      {
        id: "alone",
        type: "system",
        name: "alone",
        items: [
          { id: "page", type: "component", name: "Page" },
          { id: "cache", type: "database", name: "cache" },
        ],
      },
      { id: "events", type: "queue", name: "events", technology: "Kafka", topics: [{ name: "order.paid" }], notes: ["guarda 7 dias"] },
      { id: "archive", type: "database", name: "archive" },
    ],
    relations: [
      { id: "r1", from: "service", to: "charge", protocol: "HTTPS" },
      { id: "r2", from: "service", to: "events", protocol: "TCP" },
      { id: "r3", from: "page", to: "cache" },
    ],
  });
  expect(files["integration.md"]!.split("\n## Open decisions\n")[0]).toBe(
    [
      "# Test: integration",
      header,
      "",
      "## Systems",
      "### orders-api",
      "Status: build | Stack: FastAPI | Repo: orders-api",
      "Requirements: p95 300 ms",
      "",
      "### payment-gateway",
      "Status: existing",
      "- Business note: serviço de terceiros, cobra por chamada",
      "",
      "## Shared resources",
      "### events",
      "Status: build",
      "- Type: queue",
      "- Technology: Kafka",
      '- Topic "order.paid"',
      "- Used by: orders-api OrderService",
      "- Business note: guarda 7 dias",
      "",
      "## Integrations",
      "### orders-api OrderService -> payment-gateway POST /charges",
      "- Protocol: HTTPS",
      "",
      "### orders-api OrderService -> events",
      "- Protocol: TCP",
      "- Type: queue",
      "- Technology: Kafka",
      '- Topic "order.paid"',
      "- Business note: guarda 7 dias",
      "",
    ].join("\n"),
  );
});

test("a diagram without integrations has no integration text", () => {
  const folder = tempFolder();
  const page = { id: "page", type: "component", name: "Page" };
  const elements = [{ ...orders, items: [...orders.items, page] }, stock];
  const inside = { id: "inside", from: "page", to: "service" };
  const exportWith = (...relations: object[]) => {
    writeDiagram(folder, { formatVersion: 1, name: "Test", elements, relations });
    return boxspec(folder, "export", "test.boxspec.json");
  };

  expect(exportWith(inside)).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(folder)).not.toHaveProperty(["export/integration.md"]);

  expect(exportWith(inside, readsStock)).toEqual({
    status: 0,
    stdout:
      "Wrote export/systems/orders-api.md\nWrote export/systems/stock-api.md\nWrote export/overview.md\nWrote export/integration.md\n",
    stderr: "",
  });
  const before = filesIn(folder)["export/integration.md"];
  expect(before).toContain(readsStockTitle);

  expect(exportWith(inside)).toEqual({
    status: 0,
    stdout: "Wrote export/systems/orders-api.md\nWrote export/systems/stock-api.md\nWrote export/overview.md\n",
    stderr:
      "Warning: export/integration.md is not part of this export and was kept as it was. Delete it if you no longer need it.\n",
  });
  expect(filesIn(folder)["export/integration.md"]).toBe(before);
});

test("scenarios are shown only in the integration text", () => {
  const consumes = { id: "consumes", from: "events", to: "stock", protocol: "AMQP" };
  const exportWith = (extra: object) =>
    exportedFiles({
      elements: [orders, stock, { id: "events", type: "queue", name: "events", owner: "orders" }],
      relations: [
        { ...readsStock, ...extra },
        { ...consumes, ...extra },
      ],
    });
  const { "integration.md": withScenarios, ...others } = exportWith({ scenarios });
  const { "integration.md": without, ...othersWithout } = exportWith({});
  expect(Object.keys(others)).toEqual(["overview.md", "systems/orders-api.md", "systems/stock-api.md"]);
  expect(others).toEqual(othersWithout);

  const list = `\n- Scenarios:\n  - ${scenarios[0]}\n  - ${scenarios[1]}`;
  expect(withScenarios!.split(list)).toHaveLength(3);
  expect(withScenarios!.replaceAll(list, "")).toBe(without);
  expect(exportWith({ scenarios: [] })["integration.md"]).toBe(without);
});

test("scenarios after a note with several lines are still a list", () => {
  const files = exportedFiles({
    elements: [orders, stock],
    relations: [{ id: "r", from: "orders", to: "stock", notes: ["primeira\nsegunda"], scenarios }],
  });
  expect(files["integration.md"]).toContain(
    [
      "### orders-api -> stock-api",
      "- Business note:",
      "",
      "```text",
      "primeira",
      "segunda",
      "```",
      "",
      "- Scenarios:",
      `  - ${scenarios[0]}`,
      `  - ${scenarios[1]}`,
      "",
    ].join("\n"),
  );
});

test("scenarios inside one system are an error", () => {
  const folder = tempFolder();
  const page = { id: "page", type: "component", name: "Page" };
  const withInternal = (relation: object) =>
    writeDiagram(folder, {
      formatVersion: 1,
      name: "Test",
      elements: [{ ...orders, items: [...orders.items, page] }, stock],
      relations: [{ id: "r", from: "page", to: "service", ...relation }],
    });
  const message =
    "relations[0].scenarios: No file would show this, because the relation stays inside one system. Remove it, or link two systems.";

  // Between two items, and between a system and an item of its own.
  for (const relation of [{ scenarios }, { from: "orders", scenarios }]) {
    withInternal(relation);
    for (const command of ["validate", "export"]) {
      const { status, stderr } = boxspec(folder, command, "test.boxspec.json");
      expect(status).toBe(1);
      expect(errorLines(stderr)).toEqual([message]);
    }
  }
  expect(Object.keys(filesIn(folder))).toEqual(["test.boxspec.json"]);

  withInternal({ scenarios: [] });
  expect(boxspec(folder, "validate", "test.boxspec.json").status).toBe(0);

  // An unknown id is the only problem: nobody knows yet where the relation goes.
  withInternal({ to: "servce", scenarios });
  expect(errorLines(boxspec(folder, "validate", "test.boxspec.json").stderr)).toEqual([
    'relations[0].to: No element has the id "servce". Correct the id, or add the element.',
  ]);
});

test("the integration text ends with the open decisions of what it shows", () => {
  const files = exportedFiles({
    questions: ["começa quando?"],
    elements: [
      { id: "orders", type: "system", name: "orders-api", questions: ["usa cache?"], items: orders.items },
      {
        ...stock,
        items: [
          { ...stock.items[0], questions: ["conta reservas?"] },
          { id: "admin", type: "endpoint", name: "GET /admin" },
        ],
      },
      { id: "gateway", type: "system", name: "gateway", status: "existing", questions: ["o contrato vence?"] },
      { id: "unused", type: "system", name: "unused", status: "existing", questions: ["ainda existe?"] },
      { id: "events", type: "queue", name: "events", technology: "Kafka" },
      { id: "archive", type: "database", name: "archive" },
    ],
    relations: [
      { ...readsStock, protocol: "gRPC", scenarios },
      { id: "r2", from: "orders", to: "gateway", protocol: "SFTP", questions: ["quantas tentativas?"] },
      { id: "r3", from: "service", to: "events", protocol: "TCP", onFailure: "tenta de novo" },
      { id: "r4", from: "admin", to: "get-stock", questions: ["precisa?"] },
    ],
  });
  expect(files["integration.md"]!.split("\n## Open decisions\n")[1]).toBe(
    [
      "- Author's question about stock-api GET /stock/{sku}: conta reservas?",
      "- Author's question about gateway: o contrato vence?",
      "- events: owner not defined",
      '- orders-api OrderService -> stock-api GET /stock/{sku}: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint',
      "- orders-api -> gateway: failure behavior not defined",
      "- Author's question about orders-api -> gateway: quantas tentativas?",
      "",
    ].join("\n"),
  );
});

test("a relation without scenarios is not an open decision", () => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [orders, stock], relations: [readsStock] });
  expect(boxspec(folder, "validate", "test.boxspec.json")).toEqual({
    status: 0,
    stdout: "test.boxspec.json is valid.\n",
    stderr: "",
  });
  boxspec(folder, "export", "test.boxspec.json");
  const text = filesIn(folder)["export/integration.md"];
  expect(text).toContain(readsStockTitle);
  expect(text).not.toMatch(/Scenarios|## Open decisions/);
});
