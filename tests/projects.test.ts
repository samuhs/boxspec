import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, tempFolder, writeDiagram } from "./cli.js";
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
    "elements[0].items[0].project: Unknown field. Remove it or use one of: id, name, status, customFields, notes, questions, type, protocol, input, output, errors, authentication, requirements, serving, sla, fallback.",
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

/** The line with the status, which is the first one below the name. */
const factsOf = (content: string | undefined, name: string) => block(content, `### ${name}`)?.split("\n")[1];

test("the export says the project of each system and shared resource wherever it has their data", () => {
  const stock = {
    id: "stock",
    type: "system",
    name: "stock",
    project: "estoque",
    status: "existing",
    kind: "api",
    stack: "Go",
    items: [{ id: "get", type: "endpoint", name: "GET /stock" }],
  };
  const alone = { id: "alone", type: "system", name: "alone" };
  const files = exportedFiles({
    projects: [{ id: "estoque", name: "Estoque | *novo*" }, loja, { id: "vazio", name: "Vazio" }],
    elements: [shop, stock, { ...rates, owner: "shop" }, alone],
    relations: [
      { id: "r", from: "create", to: "get" },
      { id: "s", from: "alone", to: "rates" },
    ],
  });
  expect(files["systems/shop.md"]).toMatch(/^# shop\n.*\n\nStatus: build \| Project: Loja\n/);
  const facts = {
    stock: "Status: existing | Project: Estoque | *novo* | Kind: api | Stack: Go",
    rates: "Status: build | Project: Loja | Owner: shop",
  };
  // As a counterpart, and as what the system owns or uses.
  expect(factsOf(files["systems/shop.md"], "stock")).toBe(facts.stock);
  expect(factsOf(files["systems/shop.md"], "rates")).toBe(facts.rates);
  expect(factsOf(files["systems/alone.md"], "rates")).toBe(facts.rates);
  for (const file of ["overview.md", "integration.md"]) {
    expect(factsOf(files[file], "shop"), file).toBe("Status: build | Project: Loja");
    expect(factsOf(files[file], "stock"), file).toBe(facts.stock);
    expect(factsOf(files[file], "rates"), file).toBe(facts.rates);
    expect(factsOf(files[file], "alone"), file).toBe("Status: build");
    expect(files[file]).not.toContain("Vazio");
  }
});

test("a shape without an element keeps its project in the overview, and one of a logic does not repeat it", () => {
  const shapes = [
    { id: "step", shape: "rectangle", text: "valida", project: "loja" },
    note,
    { id: "code", shape: "circle", text: "um\ndois", project: "loja" },
    { id: "next", shape: "circle", text: "depois", project: "loja" },
    { id: "free", shape: "circle", text: "livre" },
  ];
  const flows = [
    { id: "a", from: "create", to: "step" },
    { id: "b", from: "note", to: "next", label: "então" },
    { id: "c", from: "next", to: "rates" },
  ];
  const files = exportedFiles(withProjects({ shapes, flows }));
  expect(files["systems/shop.md"]).toContain("- Logic:\n  1. valida\n");
  expect(block(files["overview.md"], "## Drawing notes")).toBe(
    [
      "## Drawing notes",
      "- lembrar do cache (Project: Loja)",
      "  1. então: depois (Project: Loja) -> rates",
      "- ```text",
      "  um",
      "  dois",
      "  ```",
      "  (Project: Loja)",
      "- livre",
    ].join("\n"),
  );
});

test("a diagram with only projects is valid and has nothing to export", () => {
  const folder = tempFolder();
  writeDiagram(folder, withProjects({ elements: [] }));
  expect(boxspec(folder, "export", "test.boxspec.json")).toMatchObject({
    status: 0,
    stdout: "The diagram has no systems. Nothing was exported.\n",
  });
});

test("two projects with the same name are told apart by their ids in the export", () => {
  const projects = [loja, { id: "loja-2", name: "Loja" }, { id: "b2b", name: "B2B" }];
  const files = exportedFiles({
    projects,
    elements: [shop, { ...rates, project: "loja-2" }, { id: "erp", type: "system", name: "erp", project: "b2b" }],
  });
  expect(factsOf(files["overview.md"], "shop")).toBe("Status: build | Project: Loja (id loja)");
  expect(factsOf(files["overview.md"], "rates")).toBe("Status: build | Project: Loja (id loja-2)");
  expect(factsOf(files["overview.md"], "erp")).toBe("Status: build | Project: B2B");
});

test("a step of another project says so in the logic of an element", () => {
  const files = exportedFiles({
    projects: [loja, { id: "estoque", name: "Estoque" }],
    elements: [shop],
    shapes: [
      { id: "own", shape: "rectangle", text: "valida", project: "loja" },
      { id: "other", shape: "rectangle", text: "baixa o estoque", project: "estoque" },
    ],
    flows: [
      { id: "a", from: "create", to: "own" },
      { id: "b", from: "own", to: "other" },
    ],
  });
  expect(files["systems/shop.md"]).toContain("- Logic:\n  1. valida\n  2. baixa o estoque (Project: Estoque)\n");
});
