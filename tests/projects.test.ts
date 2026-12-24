import { expect, test } from "vitest";
import { boxspec, errorLines, tempFolder, writeDiagram } from "./cli.js";
import { verdicts } from "./published-schema.js";

const loja = { id: "loja", name: "Loja" };
const shop = {
  id: "shop",
  type: "system",
  name: "shop",
  project: "loja",
  items: [{ id: "create", type: "endpoint", name: "POST /orders" }],
};
const rates = { id: "rates", type: "database", name: "rates", project: "loja" };
const note = { id: "note", shape: "rectangle", text: "lembrar do cache", project: "loja" };
const withProjects = (fields: object) => ({ formatVersion: 1, name: "Test", projects: [loja], elements: [shop, rates], ...fields });

/** What `validate` says about a diagram, without the lines and columns. */
function errorsIn(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  return errorLines(boxspec(folder, "validate", "test.boxspec.json").stderr);
}

test("systems, shared resources and shapes can be in a project, and nothing is left to decide because of it", () => {
  const events = { id: "events", type: "queue", name: "events", project: "loja" };
  const twins = [loja, { id: "loja-2", name: "Loja" }, { id: "vazio", name: "Vazio | <b>\"é\"</b> 🚚" }];
  const full = withProjects({ projects: twins, elements: [shop, rates, events], shapes: [note] });
  expect(verdicts(full)).toEqual({ validate: true, schema: true });
  expect(verdicts(withProjects({ projects: [], elements: [] }))).toEqual({ validate: true, schema: true });

  const decisions = (diagram: object) => {
    const folder = tempFolder();
    writeDiagram(folder, diagram);
    return boxspec(folder, "validate", "test.boxspec.json").stdout;
  };
  const { project: _, ...alone } = shop;
  expect(decisions(withProjects({ elements: [shop] }))).toBe(decisions({ formatVersion: 1, name: "Test", elements: [alone] }));
});

test("problems in projects say how to correct them", () => {
  const inItem = { ...shop, items: [{ id: "create", type: "endpoint", name: "POST /orders", project: "loja" }] };
  const projects = [loja, { id: "b", name: " " }, { name: "c" }, { id: "d", name: "d\ne", repository: "r" }, { id: "shop", name: "e" }];
  const elements = [{ ...inItem, project: "lojas" }, { ...rates, project: "shop" }];
  const shapes = [{ ...note, project: "" }, { ...note, id: "loja", project: "nobody" }];
  expect(errorsIn(withProjects({ projects, elements, shapes })).sort()).toEqual([
    'elements[0].id: The id "shop" is already used by projects[4]. Change it to a unique id.',
    "elements[0].items[0].project: Unknown field. Remove it or use one of: id, name, status, customFields, notes, questions, type, protocol, input, output, errors, authentication, requirements.",
    'elements[0].project: No project has the id "lojas". Correct the id, or add the project to "projects".',
    "projects[1].name: This is empty. Write a value.",
    'projects[2].id: Required field is missing. Add "id" as text.',
    "projects[3].name: This must be a single line. Remove the line breaks.",
    "projects[3].repository: Unknown field. Remove it or use one of: id, name.",
    "shapes[0].project: This is empty. Write a value.",
    'shapes[1].id: The id "loja" is already used by projects[0]. Change it to a unique id.',
    'shapes[1].project: No project has the id "nobody". Correct the id, or add the project to "projects".',
  ]);
  // Without the list, no id is known.
  expect(errorsIn({ formatVersion: 1, name: "Test", elements: [rates] })).toEqual([
    'elements[0].project: No project has the id "loja". Correct the id, or add the project to "projects".',
  ]);
});

test("a project is not an end of a relation or flow", () => {
  const relations = [{ id: "r", from: "shop", to: "loja" }];
  const flows = [{ id: "f", from: "loja", to: "note" }];
  expect(errorsIn(withProjects({ shapes: [note], relations, flows }))).toEqual([
    'relations[0].to: "loja" is a project, and an arrow links only what is in it. Use the id of one of its parts.',
    'flows[0].from: "loja" is a project, and an arrow links only what is in it. Use the id of one of its parts.',
  ]);
});
