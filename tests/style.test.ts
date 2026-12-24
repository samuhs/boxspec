import { expect, test } from "vitest";
import { boxspec, exportedFiles, tempFolder, writeDiagram } from "./cli.js";
import { publishedSchema, verdicts } from "./published-schema.js";

const drawn = {
  formatVersion: 1,
  name: "Test",
  projects: [{ id: "loja", name: "Loja" }],
  elements: [
    { id: "shop", type: "system", name: "shop", project: "loja", items: [{ id: "create", type: "endpoint", name: "POST /orders" }] },
    { id: "rates", type: "database", name: "rates" },
  ],
  relations: [{ id: "reads", from: "create", to: "rates" }],
  shapes: [{ id: "check", shape: "diamond", text: "tem estoque?" }],
  flows: [{ id: "starts", from: "create", to: "check" }],
};
const style = { fillColor: "#dde8fc", lineColor: "#4a78c8", textColor: "#102030", lineType: "dotted", lineWidth: 3 };
const arrowStyle = { lineColor: "#4a78c8", textColor: "#102030", lineType: "dashed", lineWidth: 2 };

function validate(layout: object) {
  const folder = tempFolder();
  writeDiagram(folder, { ...drawn, layout });
  return boxspec(folder, "validate", "test.boxspec.json");
}

test("everything that is drawn can have a style in the layout, and none of it is exported", () => {
  const layout = {
    ...Object.fromEntries(["shop", "create", "rates", "check", "loja"].map((id) => [id, style])),
    reads: arrowStyle,
    starts: arrowStyle,
  };
  expect(validate(layout)).toMatchObject({ status: 0, stderr: "" });
  expect(exportedFiles({ ...drawn, layout })).toEqual(exportedFiles(drawn));
});

test("a style written wrong is a warning, and the diagram stays valid", () => {
  const { status, stdout, stderr } = validate({
    shop: { x: 0, y: 0, fillColor: "blue", lineColor: "url(https://example.com)", textColor: "#12345678" },
    create: { fillColor: "rgb(300, 0, 0)", lineType: "wavy", lineWidth: 40 },
    reads: { fillColor: "#ffffff" },
    rates: { fillColor: "#FFF", lineColor: "10, 20, 30", textColor: "rgb(1, 2, 3)", lineWidth: 1.5 },
    check: ["#ffffff"],
    gone: { fillColor: "blue" },
  });
  expect(status).toBe(0);
  expect(stdout).toContain("test.boxspec.json is valid.\n");
  expect(stderr.trimEnd().split("\n")).toEqual([
    'Warning: layout.shop.fillColor: "blue" is not a color. Use hex, such as #dde8fc, or RGB, such as 10, 20, 30. The drawing ignores it.',
    'Warning: layout.shop.lineColor: "url(https://example.com)" is not a color. Use hex, such as #dde8fc, or RGB, such as 10, 20, 30. The drawing ignores it.',
    "Warning: layout.shop.textColor: A color cannot be transparent. Use hex with 3 or 6 digits, or RGB with 3 numbers. The drawing ignores it.",
    "Warning: layout.create.fillColor: Each number of an RGB color goes from 0 to 255. The drawing ignores it.",
    "Warning: layout.create.lineType: Use one of: solid, dashed, dotted. The drawing ignores it.",
    "Warning: layout.create.lineWidth: Use a number from 1 to 8. The drawing ignores it.",
    "Warning: layout.reads.fillColor: An arrow has no fill. The drawing ignores it.",
  ]);
});

test("the JSON Schema says what a style has, and accepts all that validate does", () => {
  const { properties, $defs } = JSON.parse(publishedSchema);
  expect(properties.layout.additionalProperties).toEqual({ $ref: "#/$defs/drawn" });
  expect(Object.keys($defs.drawn.properties)).toEqual(expect.arrayContaining(Object.keys(style)));
  for (const entry of [style, { fillColor: 7, lineWidth: "x" }, null, [1], "x"]) {
    expect(verdicts({ ...drawn, layout: { shop: entry } }), JSON.stringify(entry)).toEqual({ validate: true, schema: true });
  }
});
