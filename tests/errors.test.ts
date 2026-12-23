import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { boxspec, filesIn, ordersFolder, tempFolder, writeDiagram } from "./cli.js";

const cases: { name: string; diagram: unknown; errors: string[] }[] = [
  {
    name: "invalid JSON",
    diagram: '{\n  "formatVersion": 1\n  "name": "Test"\n}\n',
    errors: ["3:3 Invalid JSON: a comma is missing. Add a comma before this position."],
  },
  {
    name: "a truncated file",
    diagram: '{\n  "formatVersion": 1',
    errors: ['2:21 Invalid JSON: a closing "}" is missing. Add it at this position.'],
  },
  {
    name: "a file that is not a diagram",
    diagram: "[]",
    errors: ["1:1 The diagram must be an object, but it is a list. Change it to an object."],
  },
  {
    name: "an unknown format version, without judging the rest by the rules of another version",
    diagram: { formatVersion: 2, name: "Test", systems: [] },
    errors: [
      "2:20 formatVersion: Unknown format version 2. This boxspec reads version 1. Set it to 1 or use a boxspec that reads version 2.",
    ],
  },
  {
    name: "a missing required field",
    diagram: { formatVersion: 1, name: "Test", elements: [{ id: "s", type: "system" }] },
    errors: ['5:5 elements[0].name: Required field is missing. Add "name" as text.'],
  },
  {
    name: "a system name that cannot become a file name",
    diagram: { formatVersion: 1, name: "Test", elements: [{ id: "s", type: "system", name: "???" }] },
    errors: ["8:15 elements[0].name: The export file is named after this. Use at least one letter or digit."],
  },
  {
    name: "every problem at once",
    diagram: {
      name: "",
      elements: [
        {
          id: "s",
          type: "system",
          name: "api",
          stak: "Node",
          stack: 22,
          items: [
            { type: "endpoint", name: "GET /\n## Build", input: [{ required: "yes" }] },
            { id: "x", type: "endpont" },
          ],
        },
      ],
    },
    errors: [
      '1:1 formatVersion: Required field is missing. Add "formatVersion" as 1.',
      "2:11 name: This is empty. Write a value.",
      '8:15 elements[0].stak: Unknown field. Remove it or use one of: id, name, notes, type, stack, repository, items.',
      "9:16 elements[0].stack: This must be text, but it is a number. Change it to text.",
      '11:9 elements[0].items[0].id: Required field is missing. Add "id" as text.',
      '13:19 elements[0].items[0].name: This must be a single line. Remove the line breaks; longer text can go in "notes".',
      '15:13 elements[0].items[0].input[0].name: Required field is missing. Add "name" as text.',
      "16:27 elements[0].items[0].input[0].required: This must be true or false, but it is text. Change it to true or false.",
      '20:9 elements[0].items[1].name: Required field is missing. Add "name" as text.',
      "22:19 elements[0].items[1].type: Unknown or missing type. Use one of: endpoint, component.",
    ],
  },
];

describe.each(["validate", "export"])("%s reports", (command) => {
  test.each(cases)("$name", ({ diagram, errors }) => {
    const folder = tempFolder();
    writeDiagram(folder, diagram);
    const result = boxspec(folder, command, "test.boxspec.json");
    const count = errors.length === 1 ? "1 error" : `${errors.length} errors`;
    expect(result.stderr).toBe(
      `${errors.map((error) => `test.boxspec.json:${error}\n`).join("")}\n${count} found.${command === "export" ? " Nothing was exported." : ""}\n`,
    );
    expect(result).toMatchObject({ status: 1, stdout: "" });
  });
});

test.each(cases)("$name does not change the previous export", ({ diagram }) => {
  const folder = ordersFolder();
  boxspec(folder, "export", "orders.boxspec.json");
  const before = filesIn(join(folder, "export"));
  writeDiagram(folder, diagram, "orders.boxspec.json");
  expect(boxspec(folder, "export", "orders.boxspec.json").status).toBe(1);
  expect(filesIn(join(folder, "export"))).toEqual(before);
});

test("a file that cannot be read is explained without a stack trace", () => {
  const result = boxspec(tempFolder(), "validate", "missing.boxspec.json");
  expect(result).toEqual({
    status: 1,
    stdout: "",
    stderr: "Cannot read missing.boxspec.json: the file does not exist. Check the path.\n",
  });
});

test("an export that cannot be written is explained without a stack trace", () => {
  const folder = ordersFolder();
  mkdirSync(join(folder, "export"));
  writeFileSync(join(folder, "export", "systems"), "not a folder");
  const result = boxspec(folder, "export", "orders.boxspec.json");
  expect(result).toMatchObject({ status: 1, stdout: "" });
  expect(result.stderr).toMatch(/^Cannot write export\/systems\/orders-api\.md: [^\n]+\n$/);
});

test.each([[[]], [["publish", "a.json"]], [["validate"]], [["export", "a.json", "b.json"]]])(
  "wrong usage %j shows how to use the command",
  (args) => {
    expect(boxspec(tempFolder(), ...args)).toEqual({
      status: 1,
      stdout: "",
      stderr: "Usage:\n  boxspec validate <diagram>\n  boxspec export <diagram>\n",
    });
  },
);
