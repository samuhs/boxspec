import { describe, expect, test } from "vitest";
import { boxspec, errorLines, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const elements = [
  { id: "shop", type: "system", name: "shop", items: [{ id: "create", type: "endpoint", name: "POST /orders" }] },
  { id: "rates", type: "database", name: "rates" },
];
const step = { id: "step", shape: "rectangle", text: "valida\nestoque" };
const withShapes = (fields: object) => ({ formatVersion: 1, name: "Test", elements, ...fields });

/** What `validate` says about a diagram, without the lines and columns. */
function errorsIn(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  return errorLines(boxspec(folder, "validate", "test.boxspec.json").stderr);
}

test("each generic shape can be linked to a shape, a system, an item and a shared resource", () => {
  const forms = ["rectangle", "circle", "triangle", "diamond"];
  const shapes = forms.map((shape, index) => ({ id: `s${index}`, shape, text: "texto" }));
  const ends = [["s0", "s1"], ["s0", "shop"], ["create", "s2"], ["rates", "s3"], ["s3", "s3"]];
  const flows = ends.map(([from, to], index) => ({ id: `f${index}`, from, to, label: "sim" }));
  expect(verdicts(withShapes({ shapes, flows }))).toEqual({ validate: true, schema: true });
  expect(verdicts(withShapes({ shapes: [], flows: [] }))).toEqual({ validate: true, schema: true });
});

test("problems in shapes and flows say how to correct them", () => {
  const shapes = [step, { id: "b", shape: "square", text: "b" }, { id: "c", text: " " }, { id: "d", shape: "circle", text: "d", name: "d" }];
  const flows = [{ id: "f", from: "step", to: "d", label: "sim\nnão", protocol: "HTTP" }, { id: "g", from: "d" }];
  expect(errorsIn(withShapes({ shapes, flows }))).toEqual([
    "shapes[1].shape: Unknown shape. Use one of: rectangle, circle, triangle, diamond.",
    'shapes[2].shape: Required field is missing. Add "shape" as rectangle or circle or triangle or diamond.',
    "shapes[2].text: This is empty. Write a value.",
    "shapes[3].name: Unknown field. Remove it or use one of: id, shape, text, project.",
    "flows[0].label: This must be a single line. Remove the line breaks; longer text can go in a shape.",
    "flows[0].protocol: Unknown field. Remove it or use one of: id, from, to, label.",
    'flows[1].to: Required field is missing. Add "to" as text.',
  ]);
});

test("a flow needs a shape, and its ends must exist", () => {
  const flows = [
    { id: "f", from: "create", to: "rates" },
    { id: "g", from: "step", to: "nothing" },
    { id: "h", from: "f", to: "step" },
  ];
  expect(errorsIn(withShapes({ shapes: [step], flows }))).toEqual([
    'flows[0]: No end of this flow is a shape. Move it to "relations", or point one of its ends to a shape.',
    'flows[1].to: No element or shape has the id "nothing". Correct the id, or add what it should be.',
    'flows[2].from: No element or shape has the id "f". Correct the id, or add what it should be.',
  ]);
});

test("a relation does not link a shape", () => {
  const relations = [{ id: "r", from: "create", to: "step" }];
  expect(errorsIn(withShapes({ shapes: [step], relations }))).toEqual([
    'relations[0].to: "step" is a shape, and a relation links only elements. Move this to "flows", or change the id.',
  ]);
});

test("ids are unique among elements, relations, shapes and flows", () => {
  const relations = [{ id: "r", from: "create", to: "rates" }];
  const shapes = [step, { ...step, id: "create" }, { ...step, id: "r" }];
  const flows = [{ id: "step", from: "step", to: "create" }];
  expect(errorsIn(withShapes({ relations, shapes, flows }))).toEqual([
    'shapes[1].id: The id "create" is already used by elements[0].items[0]. Change it to a unique id.',
    'shapes[2].id: The id "r" is already used by relations[0]. Change it to a unique id.',
    'flows[0].id: The id "step" is already used by shapes[0]. Change it to a unique id.',
  ]);
});
