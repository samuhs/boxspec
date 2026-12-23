import { expect, test } from "vitest";
import { boxspec, ordersFolder, tempFolder, writeDiagram } from "./cli.js";

test("validate accepts a valid diagram", () => {
  const result = boxspec(ordersFolder(), "validate", "orders.boxspec.json");
  expect(result).toEqual({ status: 0, stdout: "orders.boxspec.json is valid.\n", stderr: "" });
});

test("validate accepts a file saved with a byte order mark", () => {
  const folder = tempFolder();
  writeDiagram(folder, '\uFEFF{ "formatVersion": 1, "name": "Test", "elements": [] }');
  expect(boxspec(folder, "validate", "test.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
});
