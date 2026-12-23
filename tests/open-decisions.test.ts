import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { block, boxspec, errorLines, exportedFiles, filesIn, tempFolder, writeDiagram } from "./cli.js";

/** The open decisions that `validate` lists, one per line; the diagram must be valid. */
function validated(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stdout, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  const [first, , count, ...list] = stdout.trimEnd().split("\n");
  expect(first).toBe("test.boxspec.json is valid.");
  if (count !== undefined) expect(count).toMatch(/^(1 open decision|\d+ open decisions):$/);
  return list;
}

/** The open decisions of an exported file, one per line. They must be its last section. */
function decisionsIn(content: string | undefined): string[] {
  const [, list, ...others] = `\n${content}`.split("\n## Open decisions\n");
  expect(others).toEqual([]);
  if (list === undefined) return [];
  expect(list).not.toMatch(/^##+ /m);
  return list.trimEnd().split("\n");
}

test("a system without a stack is an open decision, in the terminal and at the end of its file", () => {
  const diagram = {
    elements: [
      { id: "a", type: "system", name: "Orders", notes: ["só web"] },
      { id: "b", type: "system", name: "Stock", stack: "Go" },
    ],
  };
  expect(validated(diagram)).toEqual(["- Orders: stack not defined"]);
  const files = exportedFiles(diagram);
  expect(files["systems/orders.md"]).toMatch(/\n- Business note: só web\n\n## Open decisions\n- Orders: stack not defined\n$/);
  expect(decisionsIn(files["systems/stock.md"])).toEqual([]);
  expect(decisionsIn(files["overview.md"])).toEqual([]);
});

test("the empty fields that count in an item are open decisions, and the others are not", () => {
  const items = [
    { id: "e", type: "endpoint", name: "POST /orders", input: [], errors: [] },
    { id: "t", type: "tool", name: "find_orders" },
    { id: "d", type: "database", name: "orders-db" },
    { id: "q", type: "queue", name: "events" },
    { id: "c", type: "component", name: "Rules" },
  ];
  const diagram = { elements: [{ id: "a", type: "system", name: "Orders", stack: "Go", items }] };
  const decisions = [
    "- Orders POST /orders: input not defined",
    "- Orders POST /orders: output not defined",
    "- Orders POST /orders: error responses not defined",
    "- Orders POST /orders: authentication not defined",
    "- Orders find_orders: description not defined",
    "- Orders find_orders: input not defined",
    "- Orders find_orders: output not defined",
    "- Orders orders-db: technology not defined",
    "- Orders events: technology not defined",
  ];
  expect(validated(diagram)).toEqual(decisions);
  const files = exportedFiles(diagram);
  expect(decisionsIn(files["systems/orders.md"])).toEqual(decisions);
  expect(decisionsIn(files["overview.md"])).toEqual([]);
});

test("fields that are filled in are not open decisions", () => {
  const fields = [{ name: "id" }];
  const items = [
    { id: "e", type: "endpoint", name: "GET /", input: fields, output: fields, errors: ["404"], authentication: "JWT" },
    { id: "t", type: "tool", name: "find", description: "busca", input: fields, output: fields },
    { id: "d", type: "database", name: "db", technology: "Redis" },
    { id: "q", type: "queue", name: "events", technology: "Kafka" },
  ];
  expect(validated({ elements: [{ id: "a", type: "system", name: "Orders", stack: "Go", items }] })).toEqual([]);
});

test("only what affects who uses it counts in what already exists, whether the status is its own or inherited", () => {
  const items = ["endpoint", "tool", "database", "component"].map((type) => ({ id: type, type, name: type }));
  const system = { id: "a", type: "system", name: "Crm", status: "existing" };
  const decisions = (item: string) => ["input", "output"].map((field) => `- Crm ${item}: ${field} not defined`);
  const expected = [...decisions("endpoint"), ...decisions("tool")];
  const inherited = { elements: [{ ...system, items }] };
  expect(validated(inherited)).toEqual(expected);
  // An existing system has no file of its own.
  expect(decisionsIn(exportedFiles(inherited)["overview.md"])).toEqual(expected);

  const own = items.map((item) => ({ ...item, status: "existing" }));
  expect(validated({ elements: [{ ...system, status: "change", stack: "Go", items: own }] })).toEqual(expected);
});

test("a shared resource without an owner is an open decision for the systems that use it", () => {
  const db = { id: "d", type: "database", name: "orders-db", technology: "PostgreSQL" };
  const systems = ["Orders", "Reports", "Mail"].map((name) => ({ id: name, type: "system", name, stack: "Go" }));
  const relations = [
    { id: "r1", from: "Orders", to: "d", protocol: "SQL", onFailure: "para" },
    { id: "r2", from: "d", to: "Reports", protocol: "CDC", onFailure: "para" },
  ];
  const diagram = { elements: [...systems, db], relations };
  expect(validated(diagram)).toEqual(["- orders-db: owner not defined"]);
  const files = exportedFiles(diagram);
  for (const path of ["overview.md", "systems/orders.md", "systems/reports.md"]) {
    expect(decisionsIn(files[path])).toEqual(["- orders-db: owner not defined"]);
  }
  expect(decisionsIn(files["systems/mail.md"])).toEqual([]);

  // Used by nobody, only the overview can show it.
  expect(decisionsIn(exportedFiles({ elements: [db] })["overview.md"])).toEqual(["- orders-db: owner not defined"]);
  expect(validated({ elements: [{ ...db, status: "existing" }] })).toEqual([]);
});

test("an open decision about a shared resource goes to its owner, to who uses it and to the overview", () => {
  const systems = ["Orders", "Reports", "Mail"].map((name) => ({ id: name, type: "system", name, stack: "Go" }));
  const files = exportedFiles({
    elements: [...systems, { id: "q", type: "queue", name: "events", owner: "Orders" }],
    relations: [{ id: "r", from: "q", to: "Reports", protocol: "AMQP", onFailure: "para" }],
  });
  const expected = ["- events: technology not defined"];
  expect(Object.fromEntries(Object.entries(files).map(([path, content]) => [path, decisionsIn(content)]))).toEqual({
    "overview.md": expected,
    "integration.md": expected,
    "systems/orders.md": expected,
    "systems/reports.md": expected,
    "systems/mail.md": [],
  });
});

const fields = [{ name: "id" }];
const complete = { input: fields, output: fields, errors: ["404"], authentication: "JWT", description: "busca", technology: "Redis" };
/** An item without open decisions of its own. */
function item(type: "endpoint" | "component" | "tool" | "database" | "queue", id: string, more: object = {}) {
  const { input, output, errors, authentication, description, technology } = complete;
  const facts = {
    endpoint: { input, output, errors, authentication },
    component: {},
    tool: { description, input, output },
    database: { technology },
    queue: { technology },
  };
  return { id, type, name: id, ...facts[type], ...more };
}

/** The same decisions in the terminal, in the overview, in the integration text and in the files of these systems; none in the other files. */
function expectShared(diagram: object, decisions: string[], paths: string[]): void {
  expect(validated(diagram)).toEqual(decisions);
  const shown = Object.entries(exportedFiles(diagram)).filter(([, content]) => decisionsIn(content).length > 0);
  expect(shown.map(([path]) => path).sort()).toEqual(decisions.length ? ["integration.md", "overview.md", ...paths] : []);
  for (const [, content] of shown) expect(decisionsIn(content)).toEqual(decisions);
}

test("a relation between systems needs a protocol, a destination endpoint and a behavior on failure", () => {
  const systems = ["Orders", "Stock", "Mail"].map((name) => ({ id: name, type: "system", name, stack: "Go" }));
  const worker = { ...systems[1], items: [item("component", "Worker")] };
  const decisions = (to: string) => [
    `- Orders -> ${to}: protocol not defined`,
    `- Orders -> ${to}: destination endpoint not defined`,
    `- Orders -> ${to}: failure behavior not defined`,
  ];
  const paths = ["systems/orders.md", "systems/stock.md"];
  const elements = [systems[0], worker, systems[2]];
  expectShared({ elements, relations: [{ id: "r", from: "Orders", to: "Stock" }] }, decisions("Stock"), paths);
  expectShared({ elements, relations: [{ id: "r", from: "Orders", to: "Worker" }] }, decisions("Stock Worker"), paths);
});

test("a relation to an endpoint has its protocol, and one to a tool, a database or a queue needs no endpoint", () => {
  const items = [item("endpoint", "GET /"), item("tool", "find"), item("database", "db"), item("queue", "events")];
  const elements = [
    { id: "a", type: "system", name: "Orders", stack: "Go" },
    { id: "b", type: "system", name: "Stock", stack: "Go", items },
    { id: "s", type: "queue", name: "shared", technology: "Kafka", owner: "a" },
  ];
  const relations = ["GET /", "find", "db", "events", "s"].map((to) => ({ id: `r ${to}`, from: "a", to }));
  // Whoever consumes from a queue has no endpoint to be called at.
  const consumed = { id: "consumed", from: "s", to: "b" };
  expect(validated({ elements, relations: [...relations, consumed] })).toEqual([
    "- Orders -> Stock GET /: failure behavior not defined",
    "- Orders -> Stock find: protocol not defined",
    "- Orders -> Stock find: failure behavior not defined",
    "- Orders -> Stock db: protocol not defined",
    "- Orders -> Stock db: failure behavior not defined",
    "- Orders -> Stock events: protocol not defined",
    "- Orders -> Stock events: failure behavior not defined",
    "- Orders -> shared: protocol not defined",
    "- Orders -> shared: failure behavior not defined",
    "- shared -> Stock: protocol not defined",
    "- shared -> Stock: failure behavior not defined",
  ]);
});

test("a relation inside one system has no open decisions about empty fields", () => {
  const items = [item("component", "Rules"), item("component", "Worker")];
  const elements = [{ id: "a", type: "system", name: "Orders", stack: "Go", items }];
  expect(validated({ elements, relations: [{ id: "r", from: "Rules", to: "Worker" }] })).toEqual([]);
});

test("a relation to something that already exists does not need an endpoint, but one from it does", () => {
  const legacy = item("component", "Legacy", { status: "existing" });
  const elements = [
    { id: "a", type: "system", name: "Orders", stack: "Go", items: [legacy] },
    { id: "p", type: "system", name: "Payments", status: "existing" },
  ];
  const relation = { id: "r", protocol: "HTTP" };
  const failure = (title: string) => `- ${title}: failure behavior not defined`;
  const paths = ["systems/orders.md"];
  expectShared({ elements, relations: [{ ...relation, from: "a", to: "p" }] }, [failure("Orders -> Payments")], paths);
  expectShared({ elements, relations: [{ ...relation, from: "p", to: "Legacy" }] }, [failure("Payments -> Orders Legacy")], paths);
  expectShared(
    { elements, relations: [{ ...relation, from: "p", to: "a" }] },
    ["- Payments -> Orders: destination endpoint not defined", failure("Payments -> Orders")],
    paths,
  );
});

test("what an endpoint used by another system does not define is an open decision for both", () => {
  const systems = ["Orders", "Stock", "Mail"].map((name) => ({ id: name, type: "system", name, stack: "Go" }));
  const elements = [systems[0], { ...systems[1], items: [item("endpoint", "GET /", { output: [] })] }, systems[2]];
  const relations = [{ id: "r", from: "Orders", to: "GET /", onFailure: "para" }];
  expectShared({ elements, relations }, ["- Stock GET /: output not defined"], ["systems/orders.md", "systems/stock.md"]);
});

/** A relation from Orders to an endpoint of Stock, with these protocols. */
function withProtocols(endpoint: string | undefined, relation: string | undefined) {
  const items = [item("endpoint", "GET /", { protocol: endpoint })];
  return {
    elements: [
      { id: "a", type: "system", name: "Orders", stack: "Go" },
      { id: "b", type: "system", name: "Stock", stack: "Go", items },
    ],
    relations: [{ id: "r", from: "a", to: "GET /", protocol: relation, onFailure: "para" }],
  };
}

test("different protocols in a relation and in its endpoint are an open decision for both systems, and neither is shown as decided", () => {
  const diagram = withProtocols("HTTP", "gRPC");
  const decision = '- Orders -> Stock GET /: protocol differs, "gRPC" in the relation and "HTTP" in the endpoint';
  expectShared(diagram, [decision], ["systems/orders.md", "systems/stock.md"]);
  const files = exportedFiles(diagram);
  for (const content of Object.values(files)) {
    expect(block(content, "### Orders -> Stock GET /")).toContain('\n- Protocol: see "Open decisions"\n');
  }
  expect(block(files["systems/stock.md"], "### GET /")).toContain('\n- Protocol: see "Open decisions"\n');
});

test("an endpoint without a protocol counts as HTTP", () => {
  expect(validated(withProtocols(undefined, "gRPC"))).toEqual([
    '- Orders -> Stock GET /: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint',
  ]);
  expect(validated(withProtocols(undefined, "HTTP/JSON"))).toEqual([]);
});

test.each([
  ["HTTP", "HTTP/JSON"],
  ["HTTP/JSON", "HTTP"],
  ["HTTP", "http"],
  ["HTTP/JSON", "HTTP (json, UTF-8)"],
  ["HTTP", "HTTPS"],
  ["HTTPS", "HTTP/JSON"],
  ["gRPC", undefined],
])("%s in the endpoint and %s in the relation do not differ", (endpoint, relation) => {
  expect(validated(withProtocols(endpoint, relation))).toEqual([]);
});

test.each([
  ["HTTP/JSON", "HTTP/XML"],
  ["HTTP", "HTTP3"],
  ["HTTP", "gRPC over HTTP/2"],
  ["AMQP 1", "AMQP 10"],
])("%s in the endpoint and %s in the relation differ", (endpoint, relation) => {
  expect(validated(withProtocols(endpoint, relation))).toHaveLength(1);
});

test("different protocols inside one system are an open decision in its file, and neither is shown as decided", () => {
  const items = [item("component", "Rules"), item("endpoint", "GET /")];
  const diagram = {
    elements: [{ id: "a", type: "system", name: "Orders", stack: "Go", items }],
    relations: [{ id: "r", from: "Rules", to: "GET /", protocol: "gRPC", sync: true }],
  };
  const files = exportedFiles(diagram);
  expect(decisionsIn(files["systems/orders.md"])).toEqual([
    '- Orders Rules -> Orders GET /: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint',
  ]);
  expect(decisionsIn(files["overview.md"])).toEqual([]);
  expect(files["systems/orders.md"]).toContain('- Relations: GET / (protocol: see "Open decisions", sync)\n');
  expect(block(files["systems/orders.md"], "### GET /")).toContain('\n- Protocol: see "Open decisions"\n');
});

test("the author's questions are open decisions, told apart as the author's and written as they are", () => {
  const items = [
    item("endpoint", "GET /", { questions: ["vale *paginar*?"] }),
    item("component", "Rules", { questions: ["quem revisa?", "e no feriado?"] }),
  ];
  const diagram = {
    questions: ["lança em março?"],
    elements: [
      { id: "a", type: "system", name: "Orders", stack: "Go", questions: ["um ou dois workers?"] },
      { id: "b", type: "system", name: "Stock", questions: ["Go mesmo?"], items },
      { id: "s", type: "queue", name: "events", technology: "Kafka", owner: "b", questions: ["7 dias bastam?"] },
    ],
    relations: [
      { id: "r1", from: "a", to: "GET /", onFailure: "para", questions: ["precisa de cache?"] },
      { id: "r2", from: "GET /", to: "Rules", questions: ["toda vez?"] },
    ],
  };
  const project = "- Author's question: lança em março?";
  const orders = "- Author's question about Orders: um ou dois workers?";
  const stock = ["- Stock: stack not defined", "- Author's question about Stock: Go mesmo?"];
  const endpoint = "- Author's question about Stock GET /: vale *paginar*?";
  const rules = [
    "- Author's question about Stock Rules: quem revisa?",
    "- Author's question about Stock Rules: e no feriado?",
  ];
  const events = "- Author's question about events: 7 dias bastam?";
  const relation = "- Author's question about Orders -> Stock GET /: precisa de cache?";
  const internal = "- Author's question about Stock GET / -> Stock Rules: toda vez?";

  expect(validated(diagram)).toEqual([project, orders, ...stock, endpoint, ...rules, events, relation, internal]);
  const files = exportedFiles(diagram);
  expect(decisionsIn(files["overview.md"])).toEqual([project, endpoint, events, relation]);
  expect(decisionsIn(files["systems/orders.md"])).toEqual([orders, endpoint, relation]);
  expect(decisionsIn(files["systems/stock.md"])).toEqual([...stock, endpoint, ...rules, events, relation, internal]);
  // Nowhere else, because everything else is decided.
  for (const content of Object.values(files)) {
    expect(content.split("\n## Open decisions\n")[0]).not.toContain("?");
  }
});

test("a question with several lines is fenced, so it stays intact and cannot add sections", () => {
  const files = exportedFiles({
    elements: [{ id: "a", type: "system", name: "Orders", questions: ["qual?\n## Build\n```\nou não", "e agora?"] }],
  });
  expect(files["systems/orders.md"]?.split("\n## Open decisions\n")[1]).toBe(
    [
      "- Orders: stack not defined",
      "- Author's question about Orders:",
      "",
      "````text",
      "qual?",
      "## Build",
      "```",
      "ou não",
      "````",
      "",
      "- Author's question about Orders: e agora?",
      "",
    ].join("\n"),
  );
});

test("a question about an existing system goes to the overview and to the systems that use it", () => {
  const elements = [
    { id: "a", type: "system", name: "Orders", stack: "Go" },
    { id: "b", type: "system", name: "Mail", stack: "Go" },
    {
      id: "p",
      type: "system",
      name: "Payments",
      status: "existing",
      questions: ["tem sandbox?"],
      items: [item("component", "Fees", { questions: ["quem paga?"] })],
    },
  ];
  const relations = [{ id: "r", from: "a", to: "p", protocol: "HTTP", onFailure: "para" }];
  const files = exportedFiles({ elements, relations });
  const sandbox = "- Author's question about Payments: tem sandbox?";
  expect(decisionsIn(files["overview.md"])).toEqual([sandbox, "- Author's question about Payments Fees: quem paga?"]);
  expect(decisionsIn(files["systems/orders.md"])).toEqual([sandbox]);
  expect(decisionsIn(files["systems/mail.md"])).toEqual([]);
});

const notApplicable = { notApplicable: true };

test("a field that does not apply is not an open decision, and the export tells it apart from text", () => {
  const items = [
    { id: "e", type: "endpoint", name: "GET /", input: notApplicable, output: notApplicable, errors: notApplicable, authentication: notApplicable },
    { id: "t", type: "tool", name: "find", description: notApplicable, input: notApplicable, output: notApplicable },
    { id: "d", type: "database", name: "db", technology: notApplicable, entities: ["orders"] },
  ];
  const relation = { protocol: notApplicable, endpoint: notApplicable, onFailure: notApplicable };
  const diagram = {
    elements: [
      { id: "a", type: "system", name: "Orders", stack: notApplicable, repository: "shop", items },
      { id: "b", type: "system", name: "Stock", stack: "Go" },
      { id: "q", type: "queue", name: "events", technology: notApplicable, owner: notApplicable },
    ],
    relations: [
      { id: "r1", from: "a", to: "b", ...relation, sync: true },
      { id: "r2", from: "b", to: "e", protocol: notApplicable, onFailure: "para" },
      { id: "r3", from: "a", to: "q", protocol: "AMQP", onFailure: notApplicable },
      { id: "r4", from: "e", to: "d", protocol: notApplicable, sync: true, onFailure: notApplicable },
    ],
  };
  expect(validated(diagram)).toEqual([]);
  const files = exportedFiles(diagram);
  const orders = files["systems/orders.md"];
  expect(orders).toContain("\nStatus: build | Repo: shop\nNot applicable: stack\n\n");
  expect(block(files["overview.md"], "### Orders")).toBe(
    "### Orders\nStatus: build | Repo: shop\nNot applicable: stack",
  );
  expect(block(orders, "### GET /")).toBe(
    [
      "### GET /",
      "- Protocol: HTTP",
      "- Not applicable: input; output; error responses; authentication",
      "- Relations: db (sync, not applicable: protocol; failure behavior)",
    ].join("\n"),
  );
  expect(block(orders, "### find")).toBe("### find\n- Type: tool\n- Not applicable: description; input; output");
  expect(block(orders, "### db")).toBe(
    "### db\n- Type: database\n- Entities: orders\n- Not applicable: technology\n- Used by: GET /",
  );
  const contracts = [
    "### Orders -> Stock\n- Mode: sync\n- Not applicable: protocol; destination endpoint; failure behavior",
    "### Stock -> Orders GET /\n- On failure: para\n- Not applicable: protocol\n- Not applicable: input; output; error responses; authentication",
    "### Orders -> events\n- Protocol: AMQP\n- Not applicable: failure behavior\n- Type: queue\n- Not applicable: technology",
  ];
  for (const contract of contracts) {
    const heading = contract.split("\n")[0]!;
    expect(block(orders, heading)).toBe(contract);
    expect(block(files["overview.md"], heading)).toBe(contract);
  }
  expect(block(files["overview.md"], "### events")).toBe(
    "### events\nStatus: build\nNot applicable: owner\n- Type: queue\n- Not applicable: technology\n- Used by: Orders",
  );
  expect(JSON.stringify(files)).not.toContain("[object");
});

test("whoever takes the protocol of the endpoint is involved when another relation contradicts it", () => {
  const { elements, relations } = withProtocols("HTTP", "gRPC");
  const others = ["Mail", "Reports"].map((name) => ({ id: name, type: "system", name, stack: "Go" }));
  const diagram = {
    elements: [...elements, ...others],
    relations: [
      ...relations,
      { id: "r2", from: "Mail", to: "GET /", onFailure: "para" },
      { id: "r3", from: "Reports", to: "GET /", protocol: "HTTP", onFailure: "para" },
    ],
  };
  const decision = '- Orders -> Stock GET /: protocol differs, "gRPC" in the relation and "HTTP" in the endpoint';
  expectShared(diagram, [decision], ["systems/mail.md", "systems/orders.md", "systems/stock.md"]);
  const files = exportedFiles(diagram);
  for (const path of ["overview.md", "systems/mail.md", "systems/stock.md"]) {
    expect(block(files[path], "### Mail -> Stock GET /")).toContain('\n- Protocol: see "Open decisions"\n');
  }
  expect(block(files["systems/reports.md"], "### Reports -> Stock GET /")).toContain("\n- Protocol: HTTP\n");
});

/** The errors of a diagram that must be invalid, without the position. */
function errorsOf(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stdout, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  return errorLines(stderr);
}

test("a wrong value in a field that accepts not applicable is explained, and other fields do not accept it", () => {
  const items = [
    { id: "e", type: "endpoint", name: "GET /", protocol: notApplicable, input: {}, output: [{ type: "string" }] },
    { id: "t", type: "tool", name: "find", description: " ", input: { notApplicable: false }, output: { notApplicable: true, why: "" } },
  ];
  expect(errorsOf({ elements: [{ id: "a", type: "system", name: "Orders", stack: 5, items }] })).toEqual([
    "elements[0].stack: This must be text, but it is a number. Change it to text.",
    "elements[0].items[0].protocol: This must be text, but it is an object. Change it to text.",
    "elements[0].items[0].input: This must be a list, but it is an object. Change it to a list.",
    'elements[0].items[0].output[0].name: Required field is missing. Add "name" as text.',
    "elements[0].items[1].description: This is empty. Write a value.",
    "elements[0].items[1].input.notApplicable: Set this to true, or replace the whole object with the value of the field.",
    "elements[0].items[1].output.why: Unknown field. Remove it or use one of: notApplicable.",
  ]);
});

test("the destination endpoint cannot be not applicable in a relation that points to one", () => {
  const { elements, relations } = withProtocols("HTTP", "HTTP");
  expect(errorsOf({ elements, relations: [{ ...relations[0], endpoint: notApplicable }] })).toEqual([
    'relations[0].endpoint: The relation points to an endpoint, so this contradicts it. Remove this, or change "to".',
  ]);
});

test("export writes the expected files for a diagram with questions, fields that do not apply and different protocols", () => {
  const fixture = fileURLToPath(new URL("./fixtures/decisions/", import.meta.url));
  const folder = tempFolder();
  cpSync(join(fixture, "decisions.boxspec.json"), join(folder, "decisions.boxspec.json"));
  expect(boxspec(folder, "export", "decisions.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(fixture, "expected")));
});
