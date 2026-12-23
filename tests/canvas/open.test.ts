import { expect, test } from "vitest";
import { ordersFolder } from "../cli.js";
import { openCanvas } from "./canvas.js";

test("open shows the systems, items, relations, statuses and open decisions of the example", async () => {
  const { page } = await openCanvas(ordersFolder());
  await page.getByRole("heading", { name: "Orders and stock" }).waitFor();

  const box = (name: string) => page.getByRole("group", { name, exact: true });
  expect(await box("System orders-api, build").innerText()).toMatch(/^orders-api\s+build\s+FastAPI$/);
  expect(await box("System stock-api, change").innerText()).toMatch(/^stock-api\s+change\s+Go$/);
  // An item shows its status only when it is not the one of its system.
  expect(await box("Endpoint POST /orders of orders-api, build").innerText()).toMatch(/^POST \/orders\s+endpoint/);
  expect(await box("Endpoint POST /orders of orders-api, build").innerText()).not.toContain("build");
  expect(await box("Endpoint GET /stock/{sku} of stock-api, build").innerText()).toContain("build");
  expect(await box("Component OrderService of orders-api, build").innerText()).toContain("valida estoque");
  expect(await box("Database stock-db of stock-api, existing").innerText()).toMatch(/existing[^]*MySQL/);

  expect(await page.getByRole("group", { name: /^Relation from / }).count()).toBe(7);
  await box("Relation from orders-api OrderService to stock-api GET /stock/{sku}").waitFor();
  await box("Relation from stock-api to orders-api").waitFor();

  await page.getByRole("button", { name: "4 open decisions" }).waitFor();
  expect(await page.getByRole("list", { name: "Open decisions" }).getByRole("listitem").allInnerTexts()).toEqual([
    "orders-api GET /orders/{order_id}: error responses not defined",
    "stock-api -> orders-api: destination endpoint not defined",
    "stock-api -> orders-api: failure behavior not defined",
    "Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?",
  ]);
});
