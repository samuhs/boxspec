import { expect, test } from "vitest";
import { block, boxspec, exportedFiles, tempFolder, writeDiagram } from "./cli.js";

/** An endpoint, a database of the same system and another system. */
const shop = {
  id: "shop",
  type: "system",
  name: "shop",
  items: [
    { id: "create", type: "endpoint", name: "POST /orders" },
    { id: "find", type: "endpoint", name: "GET /orders" },
    { id: "db", type: "database", name: "orders-db" },
  ],
};
const stock = { id: "stock", type: "system", name: "stock", items: [{ id: "get", type: "endpoint", name: "GET /stock" }] };

/** Shapes whose text is their id, unless `texts` says another one. */
function shapes(ids: string, texts: Record<string, string> = {}) {
  return ids.split(" ").map((id) => ({ id, shape: "rectangle", text: texts[id] ?? id }));
}

/** Such as "create a" or "a b sim", which has a label. */
function flows(...links: string[]) {
  return links.map((link, index) => {
    const [from, to, ...label] = link.split(" ");
    return { id: `f${index}`, from, to, ...(label.length > 0 && { label: label.join(" ") }) };
  });
}

/** The logic of `POST /orders`, without the indentation of its first level. */
function logicOf(diagram: object): string | undefined {
  const files = exportedFiles({ elements: [shop, stock], ...diagram });
  return block(files["systems/shop.md"], "### POST /orders")?.split("- Logic:\n")[1]?.replace(/^  /gm, "");
}

test("three shapes in a row after an endpoint are its numbered steps", () => {
  const files = exportedFiles({
    elements: [shop],
    shapes: [
      { id: "total", shape: "circle", text: "calcula total" },
      { id: "valida", shape: "rectangle", text: "valida estoque" },
      { id: "grava", shape: "diamond", text: "grava pedido" },
    ],
    flows: flows("create valida", "valida total", "total grava"),
  });
  expect(block(files["systems/shop.md"], "### POST /orders")).toBe(
    [
      "### POST /orders",
      "- Protocol: HTTP",
      "- Logic:",
      "  1. valida estoque",
      "  2. calcula total",
      "  3. grava pedido",
    ].join("\n"),
  );
  // It is internal, and what is drawn with it is not a decision.
  expect(files["overview.md"]).not.toMatch(/estoque|Logic|valida/);
  expect(Object.keys(files)).toEqual(["overview.md", "systems/shop.md"]);
});

test("a decision has its branches under it, by their labels", () => {
  expect(
    logicOf({
      shapes: shapes("a b c d", { a: "valida estoque", b: "tem estoque?", c: "grava pedido", d: "erro 409" }),
      flows: flows("create a", "a b", "b c sim", "b d não"),
    }),
  ).toBe(
    [
      "1. valida estoque",
      "2. tem estoque?",
      "   - sim:",
      "     1. grava pedido",
      "   - não:",
      "     1. erro 409",
    ].join("\n"),
  );
});

test("branches without a label show only their steps, and one exit with a label stays in the list", () => {
  expect(
    logicOf({ shapes: shapes("a b c d e"), flows: flows("create a", "a b", "a c", "b d", "d e se der certo") }),
  ).toBe(["1. a", "   - b", "     1. d", "     2. se der certo: e", "   - c"].join("\n"));
});

test("branches that join again write the common steps once, and cite them after that", () => {
  expect(
    logicOf({
      shapes: shapes("a b c d", { a: "tem estoque?", b: "reserva", c: "compra do fornecedor", d: "grava pedido" }),
      flows: flows("create a", "a b sim", "a c não", "b d", "c d"),
    }),
  ).toBe(
    [
      "1. tem estoque?",
      "   - sim:",
      "     1. reserva",
      "     2. grava pedido",
      "   - não:",
      "     1. compra do fornecedor",
      '     2. go to step 1 > "sim" > 2, "grava pedido"',
    ].join("\n"),
  );
});

test("a loop ends by citing the step that it goes back to", () => {
  expect(
    logicOf({
      shapes: shapes("a b c", { a: "chama o pagamento", b: "respondeu?", c: "confirma" }),
      flows: flows("create a", "a b", "b a tenta de novo", "b c sim"),
    }),
  ).toBe(
    [
      "1. chama o pagamento",
      "2. respondeu?",
      '   - tenta de novo: go to step 1, "chama o pagamento"',
      "   - sim:",
      "     1. confirma",
    ].join("\n"),
  );
  // A step that goes back to itself, and a branch without a label as the place that is cited.
  expect(logicOf({ shapes: shapes("a b c"), flows: flows("create a", "create b", "a a", "b c", "c a", "c b") })).toBe(
    ["- a", '  1. go to branch 1, "a"', "- b", "  1. c", '     - go to branch 1, "a"', '     - go to branch 2, "b"'].join("\n"),
  );
});

test("a step that reaches an element names it, and the logic goes on with the other steps", () => {
  expect(
    logicOf({
      shapes: shapes("a b c d", { a: "consulta", b: "tem no cache?", c: "grava", d: "responde" }),
      flows: flows("create a", "a get", "a b", "b db sim", "b c não", "c db", "c shop", "c d", "d create fim"),
    }),
  ).toBe(
    [
      "1. consulta -> stock GET /stock",
      "2. tem no cache?",
      "   - sim: -> orders-db",
      "   - não:",
      "     1. grava -> orders-db; shop",
      "     2. responde",
      "     3. fim: -> POST /orders",
    ].join("\n"),
  );
});

test("a step reached from two elements is in the logic of both", () => {
  const files = exportedFiles({
    elements: [shop, stock],
    shapes: shapes("a b"),
    flows: flows("create a", "find b", "get b", "a b"),
  });
  const logic = (file: string, heading: string) => block(files[file], heading)!.split("- Logic:\n")[1];
  expect(logic("systems/shop.md", "### POST /orders")).toBe("  1. a\n  2. b");
  expect(logic("systems/shop.md", "### GET /orders")).toBe("  1. b");
  expect(logic("systems/stock.md", "### GET /stock")).toBe("  1. b");
});

test("a text that would change the structure of the export is fenced, and the others stay as written", () => {
  const texts = {
    a: "para cada item:\n\n  ## Build\n\t```reserva```",
    b: "# título",
    c: "1. um",
    d: "```",
    e: "preço < 10 && *não* `x` <b>",
    f: "- tira\r\n- põe",
    g: "  <div>",
  };
  expect(
    logicOf({
      shapes: shapes("a b c d e f g", texts),
      flows: flows("create a", "a b # 1", "b c", "c d", "d e", "e f", "e g", "a db"),
    }),
  ).toBe(
    [
      "1. ````text",
      "   para cada item:",
      "",
      "     ## Build",
      "   \t```reserva```",
      "   ````",
      "   -> orders-db",
      '2. "# 1": # título', // After a label, it is no longer a heading.
      "3. ```text",
      "   1. um",
      "   ```",
      "4. ````text",
      "   ```",
      "   ````",
      "5. preço < 10 && *não* `x` <b>",
      "   - ```text",
      "     - tira",
      "     - põe",
      "     ```",
      "   - ```text",
      "     <div>",
      "     ```",
    ].join("\n"),
  );
});

test("what is cited is cut to one short line", () => {
  const text = `${"muito ".repeat(20)}longo\nsegunda linha`;
  const cited = logicOf({ shapes: shapes("a b", { a: text }), flows: flows("create a", "a b", "b a") })!.split("\n").at(-1);
  expect(cited).toBe(`3. go to step 1, "${"muito ".repeat(10).trim()}…"`);
});

test("long rows, and many branches that join, always end", () => {
  const row = Array.from({ length: 20_000 }, (_, index) => `s${index}`);
  const long = logicOf({
    shapes: shapes(row.join(" ")),
    flows: flows("create s0", ...row.slice(1).map((id, index) => `s${index} ${id}`), "s19999 s0"),
  })!.split("\n");
  expect(long).toHaveLength(20_001);
  expect(long.slice(-2)).toEqual(["20000. s19999", '20001. go to step 1, "s0"']);

  // Each decision doubles the ways to the next one.
  const doors = Array.from({ length: 60 }, (_, index) => index);
  const doubled = logicOf({
    shapes: shapes(doors.map((index) => `d${index} x${index} y${index}`).join(" ")),
    flows: flows(
      "create d0",
      ...doors.flatMap((index) => [`d${index} x${index}`, `d${index} y${index}`]),
      ...doors.slice(1).flatMap((index) => [`x${index - 1} d${index}`, `y${index - 1} d${index}`]),
    ),
  })!.split("\n");
  expect(doubled).toHaveLength(60 * 3 + 59);
});

/** The section of the overview for what is drawn and is not about an element. */
const notesIn = (files: Record<string, string>) => block(files["overview.md"], "## Drawing notes")?.split("\n").slice(1);

test("a shape that points to an element, and that no element reaches, is a note of the drawing there", () => {
  const files = exportedFiles({
    elements: [shop, stock],
    shapes: shapes("a b c d", { a: "cuidado com a fila", b: "linha 1\nlinha 2" }),
    flows: flows("a create", "b create atenção", "create c", "c db", "d shop", "d get"),
  });
  expect(block(files["systems/shop.md"], "### POST /orders")).toBe(
    [
      "### POST /orders",
      "- Protocol: HTTP",
      "- Drawing note: cuidado com a fila",
      "- Drawing note (atenção):",
      "",
      "```text",
      "linha 1",
      "linha 2",
      "```",
      "",
      "- Logic:",
      "  1. c -> orders-db",
    ].join("\n"),
  );
  // A step of a logic is not a note where it arrives.
  expect(files["systems/shop.md"]!.match(/Drawing note/g)).toHaveLength(3);
  expect(files["systems/shop.md"]).toContain("Status: build\n\n- Drawing note: d\n\n## Build");
  expect(block(files["systems/stock.md"], "### GET /stock")).toMatch(/\n- Drawing note: d$/);
  expect(notesIn(files)).toBeUndefined();
});

test("the other shapes are in the overview, with their links", () => {
  const files = exportedFiles({
    elements: [shop],
    shapes: shapes("alone x y z note step remark p q"),
    flows: flows(
      "x y sim",
      "x z",
      "z x volta", // A loop with a way in.
      "note create", // It points to an element, and is linked to another shape.
      "y note",
      "create step",
      "remark step",
      "p q", // A loop with no way in.
      "q p",
    ),
  });
  expect(notesIn(files)).toEqual([
    "- alone",
    "- x",
    "  - sim:",
    "    1. y",
    "    2. note -> shop POST /orders",
    "  - z",
    '    1. volta: go to branch 2, "x"',
    '- remark -> "step", in the logic of shop POST /orders',
    "- p",
    "  1. q",
    '  2. go to branch 4, "p"',
  ]);
  expect(block(files["systems/shop.md"], "### POST /orders")).toContain("- Drawing note: note\n- Logic:\n  1. step");
});

test("the logic of what has no file of its own is in the overview", () => {
  const elements = [
    shop,
    { ...stock, status: "existing" },
    { id: "queue", type: "queue", name: "events", owner: "shop" },
  ];
  const files = exportedFiles({
    elements,
    relations: [{ id: "r", from: "create", to: "get" }, { id: "q", from: "create", to: "queue" }],
    shapes: shapes("a b c d e"),
    flows: flows("stock a", "get b", "queue c", "shop d", "e get"),
  });
  const { "overview.md": overview, "systems/shop.md": system, "integration.md": integration } = files;
  expect(block(overview, "### stock")).toMatch(/- Logic:\n  1\. a$/);
  expect(block(overview, "#### GET /stock")).toMatch(/- Drawing note: e\n- Logic:\n  1\. b$/);
  // A shared resource is described in full in both.
  expect(block(overview, "### events")).toMatch(/- Logic:\n  1\. c$/);
  expect(block(system, "### events")).toMatch(/- Logic:\n  1\. c$/);
  expect(system).toContain("Status: build\n\n- Logic:\n  1. d\n\n## Build");
  // What a system does inside is not part of an integration.
  expect(integration).not.toMatch(/Logic|Drawing/);
  for (const text of [overview, system]) expect(text!.split("\n## Contracts\n")[1]).not.toMatch(/Logic|Drawing/);
});

test("an existing item of a system that changes keeps its logic, and flows are no open decision", () => {
  const items = [{ id: "find", type: "endpoint", name: "GET /x", status: "existing", input: [{ name: "a" }], output: [{ name: "b" }] }];
  const folder = tempFolder();
  const diagram = {
    formatVersion: 1,
    name: "Test",
    elements: [{ id: "s", type: "system", name: "s", stack: "Go", status: "change", items }],
    shapes: shapes("a b"),
    flows: flows("find a", "a b"),
  };
  writeDiagram(folder, diagram);
  expect(boxspec(folder, "validate", "test.boxspec.json")).toEqual({ status: 0, stdout: "test.boxspec.json is valid.\n", stderr: "" });
  const files = exportedFiles(diagram);
  expect(files["systems/s.md"]!.split("## Do not modify\n")[1]).toMatch(/### GET \/x[^#]*- Logic:\n  1\. a\n  2\. b\n$/);
  expect(files["systems/s.md"]).not.toContain("## Open decisions");
});

test("a drawing with only shapes has them in the overview", () => {
  expect(exportedFiles({ elements: [], shapes: shapes("a b"), flows: flows("a b") })).toEqual({
    "overview.md": '# Test\n> Everything below is decided. Ask only about "Open decisions".\n\n## Drawing notes\n- a\n  1. b\n',
  });
});

test("exporting a drawing with only shapes says what was written, and not that there is nothing", () => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements: [], shapes: shapes("a") });
  expect(boxspec(folder, "export", "test.boxspec.json")).toEqual({
    status: 0,
    stdout: "Wrote export/boxspec-source.json\nWrote export/overview.md\n",
    stderr: "",
  });
});
