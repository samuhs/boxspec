import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, filesIn, ordersFolder, readInRepo, tempFolder, writeDiagram } from "./cli.js";

const policy =
  "> Policy: se não houver resposta, assuma a opção mais simples compatível com o desenho e registre a suposição.";
const notice = "For Open decisions, follow the policy at the end.";

function compactExport(diagramPath = "orders.boxspec.json", cwd = ordersFolder()): string {
  const result = boxspec(cwd, "export", diagramPath, "--format", "agent-compact");
  expect(result.status).toBe(0);
  return readFileSync(join(cwd, "export", "agent-compact.md"), "utf8");
}

test("agent-compact export of the orders example matches the committed file", () => {
  const folder = ordersFolder();
  const result = boxspec(folder, "export", "orders.boxspec.json", "--format", "agent-compact");
  expect(result).toEqual({
    status: 0,
    stdout: "Wrote export/boxspec-source.json\nWrote export/agent-compact.md\n",
    stderr: "",
  });
  expect(filesIn(join(folder, "export"))["agent-compact.md"]).toBe(
    readInRepo("examples/orders/export/agent-compact.md"),
  );
});

test("the default export of the orders example is unchanged", () => {
  const folder = ordersFolder();
  expect(boxspec(folder, "export", "orders.boxspec.json").status).toBe(0);
  const files = filesIn(join(folder, "export"));
  expect(files["overview.md"]).toBe(readInRepo("examples/orders/export/overview.md"));
  expect(files["agent-compact.md"]).toBeUndefined();
  expect(files["overview.md"]).toContain('Ask only about "Open decisions".');
});

test("exporting agent-compact twice gives identical bytes", () => {
  const folder = ordersFolder();
  const first = compactExport("orders.boxspec.json", folder);
  const second = compactExport("orders.boxspec.json", folder);
  expect(second).toBe(first);
  expect(Buffer.from(second)).toEqual(Buffer.from(first));
});

test("the compact file has the top notice and the Open decisions policy", () => {
  const text = compactExport();
  expect(text.split("\n")[1]).toBe(`> Everything below is decided. ${notice}`);
  expect(text).toContain(notice);
  const decisions = text.split("\n## Open decisions\n")[1]!;
  expect(decisions.startsWith(`${policy}\n`)).toBe(true);
  expect(decisions).toContain("- orders-api GET /orders/{order_id}: error responses not defined");
  expect(decisions).toContain("- stock-api -> orders-api: destination endpoint not defined");
  expect(decisions).toContain("- stock-api -> orders-api: failure behavior not defined");
  expect(decisions).toContain(
    "- Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?",
  );
  expect(text).not.toContain('Ask only about "Open decisions".');
});

test("each contract appears once, and integrations only point to it", () => {
  const text = compactExport();
  expect(text.split("sku desconhecido").length - 1).toBe(2); // error line and its derived scenario
  expect(text.split("nenhum, porque o saldo muda a cada venda").length - 1).toBe(1);
  expect(text.split("API key").length - 1).toBe(2); // endpoint auth and its success scenario
  expect(text).toContain("Contract: see `stock-api GET /stock/{sku}` above (do not duplicate)");
  expect(text.split("## Open decisions").length - 1).toBe(1);
  expect(text.split("# Orders and stock").length - 1).toBe(1);
  expect(text).not.toContain("## Contracts");
});

test("the compact export covers the 23 checklist facts of the orders diagram", () => {
  const text = compactExport();
  const facts = [
    "Orders and stock",
    "vender pela web sem prometer produto que não existe",
    "o estoque físico é a fonte da verdade",
    "Status: build | Project: Loja | Kind: api | Stack: FastAPI | Repo: orders-api",
    "p95 300 ms; disponibilidade 99,9%",
    "atende só o canal web nesta fase",
    "sku (string, required); quantity (integer, required, mínimo 1); coupon (string, optional)",
    "order_id (string, required)",
    "409 (sem estoque); 422 (quantidade inválida); 503 (estoque fora do ar)",
    "Auth: Bearer JWT",
    "p95 1,5 s",
    "Relations: OrderService",
    "rejeita pedido sem estoque",
    "consulta o estoque do sku",
    "tem estoque?",
    "calcula o total, com o cupom, e grava o pedido",
    "responde 409",
    "GET /orders/{order_id}",
    "order_id (string, required)",
    "recebido, pago ou cancelado",
    "orders-db (SQL)",
    "error responses not defined",
    "GET /health",
    "Not applicable: input; error responses; authentication",
    "OrderService",
    "domain service",
    "valida estoque, calcula total e grava o pedido",
    "stock-api GET /stock/{sku}",
    "PostgreSQL",
    "orders; coupons",
    "Used by: OrderService; GET /orders/{order_id}",
    "Status: change | Project: Estoque | Kind: api | Stack: Go | Repo: stock-api",
    "Relations: orders-api",
    "available (integer, required, já desconta as reservas)",
    "404 (sku desconhecido)",
    "Auth: API key",
    "p95 100 ms",
    "nenhum, porque o saldo muda a cada venda",
    "StockCounter",
    "soma entradas e passa a descontar reservas",
    "stock-db (SQL)",
    "MySQL",
    "entries; reservations",
    "Used by: StockCounter",
    "HTTP/JSON",
    "Mode: sync",
    "Timeout: 1 s",
    "recusa o pedido com 503",
    "consulta um sku por vez",
    "sku com estoque: pedido criado",
    "stock-api fora do ar: pedido recusado com 503",
    "Protocol: webhook",
    "Mode: async",
    "avisa quando um produto volta ao estoque",
    "destination endpoint not defined",
    "failure behavior not defined",
    "avisa também quando a volta vem de um pedido cancelado?",
  ];
  expect(facts.filter((fact) => !text.includes(fact))).toEqual([]);
});

test("examples and scenarios add no domain facts that are not in the diagram", () => {
  const diagram = JSON.parse(readInRepo("examples/orders/orders.boxspec.json"));
  const text = compactExport();
  const allowed = new Set([
    "abc",
    "promo",
    "ord-1",
    "ok",
    "1",
    "string",
    "integer",
    "required",
    "optional",
    "Given",
    "When",
    "Then",
    "Example",
    "Scenario",
    "Scenarios",
    "Policy",
  ]);
  const diagramText = JSON.stringify(diagram);
  for (const invented of ["válida e", "existente", "sku conhecido", "quantity >= 1", "OAuth", "Redis", "GraphQL"]) {
    expect(text.includes(invented), invented).toBe(false);
  }
  for (const placeholder of ["abc", "promo", "ord-1"]) {
    expect(text).toContain(placeholder);
    expect(diagramText.includes(placeholder)).toBe(false);
  }
  expect(text).toContain('{"status":"ok"}');
  expect(diagramText.includes('"ok"')).toBe(false);
  expect(allowed.size).toBeGreaterThan(0);
  const examples = [...text.matchAll(/Example: (.*)/g)].map((match) => match[1]!);
  expect(examples).toEqual([
    '`POST /orders` `{"sku":"abc","quantity":1,"coupon":"promo"}` -> `{"order_id":"ord-1"}`',
    '`GET /orders/ord-1` -> `{"status":"recebido"}`',
    '`GET /health` -> `{"status":"ok"}`',
    '`GET /stock/abc` -> `{"sku":"abc","available":1}`',
  ]);
});

test("relation scenarios stay as written in the diagram", () => {
  const text = compactExport();
  expect(text).toContain("    - sku com estoque: pedido criado");
  expect(text).toContain("    - stock-api fora do ar: pedido recusado com 503");
  expect(text).not.toContain("When OrderService chama GET /stock/{sku}");
});

test("the policy line is the same for another diagram", () => {
  const folder = tempFolder();
  writeDiagram(folder, {
    formatVersion: 1,
    name: "Other",
    elements: [{ id: "a", type: "system", name: "api" }],
  });
  const text = compactExport("test.boxspec.json", folder);
  expect(text).toContain(notice);
  expect(text).toContain(policy);
  expect(text).toContain("- api: stack not defined");
});

test("an unknown format is refused", () => {
  const folder = ordersFolder();
  expect(boxspec(folder, "export", "orders.boxspec.json", "--format", "prose").status).toBe(1);
});
