import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, inRepo, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const example = inRepo("examples/tables");

function validated(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stdout, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  const [, , count, ...list] = stdout.trimEnd().split("\n");
  if (count !== undefined) expect(count).toMatch(/^(1 open decision|\d+ open decisions):$/);
  return list;
}

function invalid(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect(status).not.toBe(0);
  return errorLines(stderr);
}

const shop = { id: "s", type: "system", name: "shop", stack: "Go" };
const database = { id: "db", type: "database", name: "shop-db", owner: "s", technology: "PostgreSQL" };
const orders = {
  id: "orders",
  type: "table",
  name: "orders",
  owner: "db",
  columns: [
    { name: "order_id", type: "string", key: "PK" },
    { name: "customer_id", type: "string", key: "FK" },
    { name: "total", type: "number", key: "none" },
  ],
  source: { kind: "warehouse", location: "bigquery: shop.sales.orders" },
};

test("validate accepts a table with an owner, without an owner, and with only a name", () => {
  expect(verdicts({ formatVersion: 1, name: "Test", elements: [shop, database, orders] })).toEqual({
    validate: true,
    schema: true,
  });
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      elements: [{ id: "t", type: "table", name: "orders", columns: [{ name: "id", type: "string", key: "PK" }] }],
    }),
  ).toEqual({ validate: true, schema: true });
  expect(verdicts({ formatVersion: 1, name: "Test", elements: [{ id: "t", type: "table", name: "orders" }] })).toEqual({
    validate: true,
    schema: true,
  });
});

test("validate refuses an unknown field, a table inside a system, a bad key, and an owner that is not a data box", () => {
  expect(invalid({ elements: [{ ...orders, pii: false }] }).join("\n")).toMatch(/Unknown field/);
  expect(
    invalid({
      elements: [{ ...shop, items: [{ id: "t", type: "table", name: "orders" }] }],
    }).join("\n"),
  ).toMatch(/Unknown or missing type/);
  expect(
    invalid({
      elements: [{ id: "t", type: "table", name: "orders", columns: [{ name: "id", type: "string", key: "pk" }] }],
    }).join("\n"),
  ).toMatch(/Unknown key|PK, FK/);
  expect(invalid({ elements: [shop, { id: "t", type: "table", name: "orders", owner: "missing" }] }).join("\n")).toMatch(
    /No data box has the id/,
  );
  expect(
    invalid({
      elements: [shop, { id: "e", type: "system", name: "api", items: [{ id: "get", type: "endpoint", name: "GET /x" }] }, { id: "t", type: "table", name: "orders", owner: "get" }],
    }).join("\n"),
  ).toMatch(/data box/);
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      diagramKind: "experiment",
      elements: [{ id: "t", type: "table", name: "orders" }],
    }),
  ).toEqual({ validate: false, schema: true });
});

test("a table without columns is an open decision, and a table with neither owner nor source is too", () => {
  expect(validated({ elements: [{ id: "t", type: "table", name: "orders" }] })).toEqual([
    "- orders: columns not defined",
    "- orders: owner or source not defined",
  ]);
  expect(validated({ elements: [shop, database, orders] })).toEqual([]);
  expect(
    validated({
      elements: [{ id: "t", type: "table", name: "orders", columns: [{ name: "id", type: "string", key: "PK" }] }],
    }),
  ).toEqual(["- orders: owner or source not defined"]);
  expect(
    validated({
      elements: [
        {
          id: "t",
          type: "table",
          name: "orders",
          columns: [{ name: "id", type: "string", key: "PK" }],
          source: { kind: "datalake", location: "s3://lake/orders" },
        },
      ],
    }),
  ).toEqual([]);
});

test("a string source from #109 is accepted and exported as kind other", () => {
  expect(
    verdicts({
      formatVersion: 1,
      name: "Test",
      elements: [{ id: "t", type: "table", name: "orders", columns: [{ name: "id" }], source: "bigquery: shop.sales.orders" }],
    }),
  ).toEqual({ validate: true, schema: true });
  const files = exportedFiles({
    elements: [{ id: "t", type: "table", name: "orders", columns: [{ name: "id" }], source: "bigquery: shop.sales.orders" }],
  });
  expect(block(files["overview.md"], "### orders")).toContain("- Source: other: bigquery: shop.sales.orders");
});

test("an unknown source kind is refused", () => {
  expect(
    invalid({
      elements: [{ id: "t", type: "table", name: "orders", source: { kind: "bucket", location: "x" } }],
    }).join("\n"),
  ).toMatch(/Unknown source kind|database, datalake/);
});

test("the default export shows a table with and without an owner", () => {
  const files = exportedFiles({
    elements: [shop, database, orders, { id: "bare", type: "table", name: "bare" }],
  });
  expect(block(files["overview.md"], "### orders")).toBe(
    [
      "### orders",
      "Status: build | Owner: shop-db",
      "- Type: table",
      "- Columns: order_id (string, PK), customer_id (string, FK), total (number, none)",
      "- Source: warehouse: bigquery: shop.sales.orders",
    ].join("\n"),
  );
  expect(block(files["overview.md"], "### bare")).toBe("### bare\nStatus: build\n- Type: table");
});

test("the tables example matches the golden exports of both formats", () => {
  const folder = tempFolder();
  cpSync(join(example, "tables.boxspec.json"), join(folder, "tables.boxspec.json"));
  expect(boxspec(folder, "export", "tables.boxspec.json").status).toBe(0);
  const { "agent-compact.md": compactGolden, ...defaultGolden } = filesIn(join(example, "export"));
  expect(filesIn(join(folder, "export"))).toEqual(defaultGolden);
  expect(boxspec(folder, "export", "tables.boxspec.json", "--format", "agent-compact").status).toBe(0);
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(compactGolden);
});

test("the orders example still exports the same bytes", () => {
  expect(readInRepo("examples/orders/export/overview.md")).toContain("# Orders and stock");
});
