import { expect, test } from "vitest";
import { block, exportedFiles } from "./cli.js";

test("a tool shows its description, input and output inside the system that offers it", () => {
  const files = exportedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Orders",
        items: [
          {
            id: "t",
            type: "tool",
            name: "find_orders",
            description: "busca pedidos do cliente",
            input: [{ name: "email", type: "string", required: true }],
            output: [{ name: "orders", type: "Order[]", note: "mais novos primeiro" }],
            notes: ["só pedidos pagos"],
          },
          { id: "u", type: "tool", name: "cancel_order" },
        ],
      },
    ],
  });
  expect(block(files["systems/orders.md"], "### find_orders")).toBe(
    [
      "### find_orders",
      "- Type: tool",
      "- Description: busca pedidos do cliente",
      "- Input: email (string, required)",
      "- Output:",
      "  - orders (Order[]): mais novos primeiro",
      "- Business note: só pedidos pagos",
    ].join("\n"),
  );
  expect(block(files["systems/orders.md"], "### cancel_order")).toBe("### cancel_order\n- Type: tool");
});

test("a relation to a tool shows on both sides which system uses it", () => {
  const files = exportedFiles({
    elements: [
      {
        id: "a",
        type: "system",
        name: "Support",
        items: [{ id: "p", type: "component", name: "Planner" }],
      },
      { id: "c", type: "system", name: "Sales" },
      {
        id: "b",
        type: "system",
        name: "Orders",
        items: [
          { id: "t", type: "tool", name: "find_orders", description: "busca\npedidos", notes: ["só pagos"] },
          { id: "i", type: "component", name: "Indexer" },
        ],
      },
    ],
    relations: [
      { id: "r1", from: "p", to: "t", protocol: "MCP" },
      { id: "r2", from: "c", to: "t" },
      { id: "r3", from: "i", to: "t" },
      { id: "r4", from: "c", to: "t", sync: false },
    ],
  });
  const contract = [
    "### Support Planner -> Orders find_orders",
    "- Protocol: MCP",
    "- Used by: Support Planner",
    "- Type: tool",
    "- Description:",
    "",
    "```text",
    "busca",
    "pedidos",
    "```",
    "",
    "- Business note: só pagos",
  ].join("\n");
  for (const path of ["systems/support.md", "systems/orders.md", "overview.md"]) {
    expect(block(files[path], "### Support Planner -> Orders find_orders")).toBe(contract);
  }
  expect(block(files["systems/support.md"], "### Planner")).toBe("### Planner\n- Relations: Orders find_orders");
  expect(block(files["systems/sales.md"], "### Sales -> Orders find_orders")).toContain("\n- Used by: Sales\n");
  // Once per user, even with two relations, and without the system's name for one inside it.
  expect(files["systems/orders.md"]).toContain("```\n\n- Used by: Support Planner; Sales; Indexer\n- Business note: só pagos\n");
});
