import { expect, test } from "vitest";
import { block, exportedFiles } from "./cli.js";

test("a database shows its technology and entities, in the section of its status", () => {
  const files = exportedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        status: "change",
        items: [
          {
            id: "d1",
            type: "database",
            name: "orders-db",
            technology: "PostgreSQL",
            entities: ["orders", "items (sku, quantity)"],
            customFields: [{ name: "Backup", value: "diário" }],
            notes: ["guarda 5 anos"],
          },
          { id: "d2", type: "database", name: "cache", status: "build" },
          { id: "d3", type: "database", name: "legacy", status: "existing" },
          { id: "c", type: "component", name: "Rules" },
        ],
      },
    ],
    relations: [{ id: "r", from: "c", to: "d1", protocol: "SQL" }],
  });
  expect(files["systems/orders.md"]).toContain(
    [
      "## Build",
      "### cache",
      "- Type: database",
      "",
      "## Change",
      "### orders-db",
      "- Type: database",
      "- Technology: PostgreSQL",
      "- Entities: orders; items (sku, quantity)",
      "- Used by: Rules",
      '- Custom field "Backup": diário',
      "- Business note: guarda 5 anos",
      "",
      "### Rules",
      "- Relations: orders-db (SQL)",
      "",
      "## Already exists, do not modify",
      "### legacy",
      "- Type: database",
      "",
    ].join("\n"),
  );
});

const created = {
  name: "order.created",
  fields: [
    { name: "order_id", type: "string", required: true },
    { name: "total", type: "integer", note: "em centavos" },
  ],
};
const topics = [created, { name: "order:paid", fields: [{ name: "order_id" }] }, { name: "order.lost" }];
const topicLines = [
  '- Topic "order.created":',
  "  - order_id (string, required)",
  "  - total (integer): em centavos",
  '- Topic "order:paid": order_id',
  '- Topic "order.lost"',
];

test("a queue shows its topics, their fields, and who publishes and consumes, inside its system", () => {
  const files = exportedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        items: [
          { id: "q", type: "queue", name: "events", technology: "RabbitMQ", topics },
          { id: "c1", type: "component", name: "Checkout" },
          { id: "c2", type: "component", name: "Indexer" },
        ],
      },
    ],
    relations: [
      { id: "r1", from: "c1", to: "q" },
      { id: "r2", from: "q", to: "c2", onFailure: "tenta de novo" },
    ],
  });
  expect(block(files["systems/orders.md"], "### events")).toBe(
    [
      "### events",
      "- Type: queue",
      "- Technology: RabbitMQ",
      ...topicLines,
      "- Relations: Indexer (on failure: tenta de novo)",
      "- Used by: Checkout; Indexer",
    ].join("\n"),
  );
});

test("the topics of a queue are the same for the system that publishes and for the one that consumes", () => {
  const files = exportedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        items: [{ id: "q", type: "queue", name: "events", topics, notes: ["guarda 7 dias"] }],
      },
      { id: "p", type: "system", name: "Shop" },
      {
        id: "m",
        type: "system",
        name: "Mail",
        items: [{ id: "s", type: "component", name: "Sender", responsibility: "avisa o cliente" }],
      },
    ],
    relations: [
      { id: "r1", from: "p", to: "q", protocol: "AMQP" },
      { id: "r2", from: "q", to: "s", notes: ["um por vez"] },
    ],
  });
  const published = [
    "### Shop -> Orders events",
    "- Protocol: AMQP",
    "- Type: queue",
    ...topicLines,
    "- Business note: guarda 7 dias",
  ].join("\n");
  const consumed = [
    "### Orders events -> Mail Sender",
    "- Business note: um por vez",
    "- Type: queue",
    ...topicLines,
    "- Business note: guarda 7 dias",
    "- Responsibility: avisa o cliente",
  ].join("\n");
  for (const path of ["systems/shop.md", "systems/orders.md", "overview.md"]) {
    expect(block(files[path], "### Shop -> Orders events")).toBe(published);
  }
  for (const path of ["systems/mail.md", "systems/orders.md", "overview.md"]) {
    expect(block(files[path], "### Orders events -> Mail Sender")).toBe(consumed);
  }
  expect(files["systems/orders.md"]).toContain("\n- Used by: Shop; Mail Sender\n");
});
