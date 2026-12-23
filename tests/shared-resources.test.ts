import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { block, boxspec, exportedFiles, filesIn, header, tempFolder, writeDiagram } from "./cli.js";

test("the overview shows a shared resource with its owner and who uses it, even in a diagram without systems", () => {
  const db = { id: "d", type: "database", name: "orders-db", technology: "PostgreSQL", entities: ["orders"] };
  expect(exportedFiles({ elements: [db] })).toEqual({
    "overview.md": `# Test\n${header}\n\n## Shared resources\n### orders-db\nStatus: build\n- Type: database\n- Technology: PostgreSQL\n- Entities: orders\n`,
  });

  const files = exportedFiles({
    elements: [
      { ...db, status: "change", owner: "a", notes: ["guarda 5 anos"] },
      { id: "a", type: "system", name: "Orders" },
      { id: "b", type: "system", name: "Reports", items: [{ id: "c", type: "component", name: "Daily" }] },
    ],
    relations: [
      { id: "r1", from: "a", to: "d", protocol: "SQL" },
      { id: "r2", from: "c", to: "d", notes: ["só leitura"] },
    ],
  });
  expect(files["overview.md"]).toBe(
    [
      "# Test",
      header,
      "",
      "## Systems",
      "### Orders",
      "Status: build",
      "",
      "### Reports",
      "Status: build",
      "",
      "## Shared resources",
      "### orders-db",
      "Status: change | Owner: Orders",
      "- Type: database",
      "- Technology: PostgreSQL",
      "- Entities: orders",
      "- Used by: Orders; Reports Daily",
      "- Business note: guarda 5 anos",
      "",
      "## Relations",
      "- Orders -> orders-db",
      "- Reports Daily -> orders-db",
      "",
      "## Contracts",
      "### Orders -> orders-db",
      "- Protocol: SQL",
      "- Type: database",
      "- Technology: PostgreSQL",
      "- Entities: orders",
      "- Business note: guarda 5 anos",
      "",
      "### Reports Daily -> orders-db",
      "- Business note: só leitura",
      "- Type: database",
      "- Technology: PostgreSQL",
      "- Entities: orders",
      "- Business note: guarda 5 anos",
      "",
    ].join("\n"),
  );
});

const topics = [
  { name: "order.created", fields: [{ name: "order_id", type: "string", required: true, note: "UUID" }] },
  { name: "order.lost" },
];
const topicLines = ['- Topic "order.created":', "  - order_id (string, required): UUID", '- Topic "order.lost"'];

test("the owner has the shared resource as its work, by status, and the systems that use it must not modify it", () => {
  const files = exportedFiles({
    elements: [
      { id: "q", type: "queue", name: "events", owner: "a", technology: "Kafka", topics, notes: ["guarda 7 dias"] },
      { id: "d", type: "database", name: "sales-db", owner: "a", status: "change" },
      { id: "l", type: "database", name: "legacy-db", owner: "a", status: "existing" },
      {
        id: "a",
        type: "system",
        name: "Orders",
        items: [{ id: "c", type: "component", name: "Checkout" }],
      },
      { id: "m", type: "system", name: "Mail" },
      { id: "x", type: "system", name: "Unrelated" },
    ],
    relations: [
      { id: "r1", from: "c", to: "q", protocol: "TCP" },
      { id: "r2", from: "q", to: "m", onFailure: "tenta 3 vezes" },
    ],
  });
  const facts = ["- Type: queue", "- Technology: Kafka", ...topicLines];
  const published = ["### Orders Checkout -> events", "- Protocol: TCP", ...facts, "- Business note: guarda 7 dias"];
  const consumed = ["### events -> Mail", "- On failure: tenta 3 vezes", ...facts, "- Business note: guarda 7 dias"];
  const events = [
    "### events",
    "Status: build | Owner: Orders",
    ...facts,
    "- Relations: Mail",
    "- Used by: Orders Checkout; Mail",
    "- Business note: guarda 7 dias",
  ];
  expect(files["systems/orders.md"]).toBe(
    [
      "# Orders",
      header,
      "",
      "Status: build",
      "",
      "## Build",
      "### Checkout",
      "- Relations: events",
      "",
      ...events,
      "",
      "## Change",
      "### sales-db",
      "Status: change | Owner: Orders",
      "- Type: database",
      "",
      "## Already exists, do not modify",
      "### legacy-db",
      "Status: existing | Owner: Orders",
      "- Type: database",
      "",
      "## Contracts",
      ...published,
      "",
      ...consumed,
      "",
    ].join("\n"),
  );
  expect(files["systems/mail.md"]).toBe(
    [
      "# Mail",
      header,
      "",
      "Status: build",
      "",
      "## Already exists, do not modify",
      "### events",
      "Status: build | Owner: Orders",
      "",
      "## Contracts",
      ...consumed,
      "",
    ].join("\n"),
  );
  expect(files["systems/unrelated.md"]).toBe(`# Unrelated\n${header}\n\nStatus: build\n`);
  expect(block(files["overview.md"], "### events")).toBe(events.join("\n"));
  expect(block(files["overview.md"], "### Orders Checkout -> events")).toBe(published.join("\n"));
  expect(block(files["overview.md"], "### events -> Mail")).toBe(consumed.join("\n"));
});

test("a shared resource without an owner is the work of none of the systems that use it", () => {
  const files = exportedFiles({
    elements: [
      { id: "a", type: "system", name: "Orders" },
      { id: "b", type: "system", name: "Reports", status: "change" },
      { id: "d", type: "database", name: "orders-db", status: "build" },
    ],
    relations: [
      { id: "r1", from: "a", to: "d" },
      { id: "r2", from: "b", to: "d" },
    ],
  });
  for (const path of ["systems/orders.md", "systems/reports.md"]) {
    expect(files[path]).toContain(
      "\n\n## Already exists, do not modify\n### orders-db\nStatus: build\n\n## Contracts\n",
    );
    expect(files[path]).not.toMatch(/## (Build|Change)/);
  }
  expect(block(files["overview.md"], "### orders-db")).toBe(
    "### orders-db\nStatus: build\n- Type: database\n- Used by: Orders; Reports",
  );
});

test("a shared resource that feeds another one is a contract for the owners of both", () => {
  const files = exportedFiles({
    elements: [
      { id: "a", type: "system", name: "Orders" },
      { id: "b", type: "system", name: "Reports" },
      { id: "d", type: "database", name: "orders-db", owner: "a", entities: ["orders"] },
      { id: "q", type: "queue", name: "changes", owner: "b", topics },
    ],
    relations: [{ id: "r", from: "d", to: "q", protocol: "CDC" }],
  });
  const contract = [
    "### orders-db -> changes",
    "- Protocol: CDC",
    "- Type: database",
    "- Entities: orders",
    "- Type: queue",
    ...topicLines,
  ].join("\n");
  for (const content of Object.values(files)) expect(block(content, "### orders-db -> changes")).toBe(contract);
  expect(files["systems/orders.md"]).toContain("do not modify\n### changes\nStatus: build | Owner: Reports\n\n");
  expect(files["systems/reports.md"]).toContain("do not modify\n### orders-db\nStatus: build | Owner: Orders\n\n");
});

/** The errors of a diagram that must be invalid, without the position. The earlier export must stay as it was. */
function errorsOf(diagram: object): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stdout, stderr } = boxspec(folder, "export", "test.boxspec.json");
  expect({ status, stdout, files: Object.keys(filesIn(folder)) }).toEqual({
    status: 1,
    stdout: "",
    files: ["test.boxspec.json"],
  });
  return stderr
    .split("\n\n")[0]!
    .split("\n")
    .map((error) => error.replace(/^\S+ /, ""));
}

test("an owner that is not a system of the diagram is an error", () => {
  const elements = [
    { id: "a", type: "system", name: "Orders", items: [{ id: "c", type: "component", name: "Checkout" }] },
    { id: "d1", type: "database", name: "one", owner: "ordres" },
    { id: "d2", type: "database", name: "two", owner: "c" },
    { id: "q", type: "queue", name: "three", owner: "d1" },
    { id: "d3", type: "database", name: "four", owner: "a" },
  ];
  expect(errorsOf({ elements })).toEqual([
    'elements[1].owner: No system has the id "ordres". Correct the id, or add the system.',
    'elements[2].owner: No system has the id "c". Correct the id, or add the system.',
    'elements[3].owner: No system has the id "d1". Correct the id, or add the system.',
  ]);
});

test("a shared resource to build or change with an existing owner is an error, because no file would show it as work", () => {
  const resources = [{}, { status: "build" }, { status: "change" }, { status: "existing" }].map((status, index) => ({
    id: `d${index}`,
    type: "database",
    name: "db",
    owner: "a",
    ...status,
  }));
  const message =
    "The owner is an existing system, which gets no file, so nobody would see this work. Set elements[4].status to change, or this one to existing.";
  expect(errorsOf({ elements: [...resources, { id: "a", type: "system", name: "Orders", status: "existing" }] })).toEqual([
    `elements[0].status: ${message}`,
    `elements[1].status: ${message}`,
    `elements[2].status: ${message}`,
  ]);
});

test("a database inside a system takes no owner, and ids and relations consider shared resources", () => {
  const elements = [
    { id: "a", type: "system", name: "Orders", items: [{ id: "d", type: "database", name: "db", owner: "a" }] },
    { id: "d", type: "queue", name: "events" },
  ];
  expect(errorsOf({ elements, relations: [{ id: "r", from: "d", to: "x" }] })).toEqual([
    "elements[0].items[0].owner: Unknown field. Remove it or use one of: id, name, status, customFields, notes, type, technology, entities.",
    'elements[1].id: The id "d" is already used by elements[0].items[0]. Change it to a unique id.',
    'relations[0].to: No element has the id "x". Correct the id, or add the element.',
  ]);
});

test("export writes the expected files for systems with their own databases, a shared queue and a shared database", () => {
  const fixture = fileURLToPath(new URL("./fixtures/shared/", import.meta.url));
  const folder = tempFolder();
  cpSync(join(fixture, "shared.boxspec.json"), join(folder, "shared.boxspec.json"));
  expect(boxspec(folder, "export", "shared.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(fixture, "expected")));
});
