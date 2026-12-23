import { expect, test } from "vitest";
import { boxspec, ordersFolder, tempFolder, writeDiagram } from "./cli.js";

test("validate accepts a valid diagram and lists its open decisions", () => {
  const result = boxspec(ordersFolder(), "validate", "orders.boxspec.json");
  expect(result).toEqual({
    status: 0,
    stdout: `orders.boxspec.json is valid.

6 open decisions:
- orders-api WatchOrder: input not defined
- orders-api WatchOrder: output not defined
- orders-api WatchOrder: error responses not defined
- orders-api WatchOrder: authentication not defined
- stock-api -> orders-api: destination endpoint not defined
- stock-api -> orders-api: failure behavior not defined
`,
    stderr: "",
  });
});

test("validate accepts a file saved with a byte order mark", () => {
  const folder = tempFolder();
  writeDiagram(folder, '\uFEFF{ "formatVersion": 1, "name": "Test", "elements": [] }');
  expect(boxspec(folder, "validate", "test.boxspec.json")).toEqual({
    status: 0,
    stdout: "test.boxspec.json is valid.\n",
    stderr: "",
  });
});
