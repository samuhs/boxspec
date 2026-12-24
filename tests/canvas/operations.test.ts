import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { filesIn, ordersExample, ordersFolder, tempFolder, writeDiagram } from "../cli.js";
import { call, serveCanvas, tokenOf } from "./canvas.js";

// Operations that the canvas does not offer yet, or that need two requests at once, by the calls that it uses.

const ordersText = readFileSync(join(ordersExample, "orders.boxspec.json"), "utf8");

async function serve(folder: string, file = "orders.boxspec.json") {
  const { url } = await serveCanvas(folder, file);
  const headers = { "X-Boxspec-Token": tokenOf(url) };
  const read = async () => JSON.parse((await call(url, { headers })).body);
  const post = async (path: string, body: object) => {
    const answer = await call(url, { path, method: "POST", headers, body: JSON.stringify(body) });
    return { status: answer.status, ...JSON.parse(answer.body) };
  };
  return {
    read,
    post,
    /** Over what the file has now. */
    apply: async (...operations: object[]) =>
      post("/api/operations", { revision: (await read()).revision, operations }),
    text: () => readFileSync(join(folder, file), "utf8"),
  };
}

const element = (id: string) => ({ kind: "element", id });

test("new boxes and relations get an id from their name, and it is unique", async () => {
  const folder = tempFolder();
  const { apply, text } = await serve(folder, "loja.boxspec.json");
  expect(await apply({ op: "add", element: { type: "system", name: "Pedidos Olá", stack: "Go" } })).toMatchObject({
    status: 200,
    selected: element("pedidos-ola"),
    summary: 'Added system Pedidos Olá with {"stack":"Go"}.',
    source: text(),
  });
  const add = async (operation: object) => (await apply({ op: "add", ...operation })).selected.id;
  expect(await add({ element: { type: "queue", name: "pedidos olá" } })).toBe("pedidos-ola-2");
  expect(await add({ element: { type: "database", name: "!!" } })).toBe("database");
  expect(await add({ parent: "pedidos-ola", element: { type: "component", name: "Pedidos olá" } })).toBe("pedidos-ola-3");
  expect(await apply({ op: "connect", from: "pedidos-ola-3", to: "database" })).toMatchObject({
    selected: { kind: "relation", id: "pedidos-ola-3-database" },
    summary: "Added relation Pedidos Olá Pedidos olá -> !!.",
  });
  await apply({ op: "connect", from: "pedidos-ola-3", to: "database" });

  expect(text()).toBe(`{
  "formatVersion": 1,
  "name": "loja",
  "elements": [
    {
      "id": "pedidos-ola",
      "type": "system",
      "name": "Pedidos Olá",
      "stack": "Go",
      "items": [
        {
          "id": "pedidos-ola-3",
          "type": "component",
          "name": "Pedidos olá"
        }
      ]
    },
    {
      "id": "pedidos-ola-2",
      "type": "queue",
      "name": "pedidos olá"
    },
    {
      "id": "database",
      "type": "database",
      "name": "!!"
    }
  ],
  "relations": [
    {
      "id": "pedidos-ola-3-database",
      "from": "pedidos-ola-3",
      "to": "database"
    },
    {
      "id": "pedidos-ola-3-database-2",
      "from": "pedidos-ola-3",
      "to": "database"
    }
  ]
}
`);
});

test("fields are set and cleared without touching the others", async () => {
  const { apply, text } = await serve(ordersFolder());
  const relation = { kind: "relation", id: "service-reads-stock" };
  expect(await apply({ op: "set", target: relation, field: "timeout", value: "2 s" })).toMatchObject({
    status: 200,
    selected: relation,
    summary: "Set timeout of relation OrderService -> GET /stock/{sku} to 2 s.",
  });
  let expected = ordersText.replace('"timeout": "1 s"', '"timeout": "2 s"');
  expect(text()).toBe(expected);

  // An entry at the end of a list, and the first and the last field of an object.
  const errors = ["409: sem estoque", "422: quantidade inválida", "503: estoque fora do ar", "500: falha"];
  await apply({ op: "set", target: element("create-order"), field: "errors", value: errors });
  expected = expected.replace('"503: estoque fora do ar"]', '"503: estoque fora do ar", "500: falha"]');
  expect(text()).toBe(expected);
  await apply({ op: "clear", target: element("stock-db"), field: "entities" });
  expected = expected.replace(',\n          "entities": ["entries", "reservations"]', "");
  expect(text()).toBe(expected);
  expect(await apply({ op: "clear", target: { kind: "diagram" }, field: "objective" })).toMatchObject({
    summary: "Cleared objective of the diagram.",
  });
  expected = expected.replace(/ *"objective".*\n/, "");
  expect(text()).toBe(expected);
});

test("a diagram in one line stays in one line", async () => {
  const folder = tempFolder();
  const system = (id: string) => ({ id, type: "system", name: id });
  const diagram = { formatVersion: 1, name: "Test", elements: [system("a"), system("b"), system("c")] };
  writeDiagram(folder, JSON.stringify(diagram));
  const { apply, text } = await serve(folder, "test.boxspec.json");
  await apply({ op: "remove", target: element("a") });
  await apply({ op: "remove", target: element("c") });
  await apply({ op: "add", element: { type: "queue", name: "q" } });
  await apply({ op: "place", layout: { b: { x: 1, y: 2 } } });
  const queue = { id: "q", type: "queue", name: "q" };
  expect(text()).toBe(JSON.stringify({ ...diagram, elements: [system("b"), queue], layout: { b: { x: 1, y: 2 } } }));
  await apply({ op: "remove", target: element("b") });
  await apply({ op: "remove", target: element("q") });
  expect(text()).toBe(JSON.stringify({ ...diagram, elements: [], layout: {} }));
});

test("operations are done all together or not at all", async () => {
  const { apply, text } = await serve(ordersFolder());
  const set = (field: string, value: unknown) => ({ op: "set", target: element("stock-api"), field, value });
  const refusals: [object, string][] = [
    [set("status", "existing"), "status of GET /stock/{sku}: An existing system gets no file, so nobody would see this work. Set status of stock-api to change, or this one to existing."],
    [set("colour", "red"), "colour of stock-api: Unknown field."],
    [set("id", "other"), '"id" cannot be changed here.'],
    [set("__proto__", {}), '"__proto__" cannot be changed here.'],
    [{ op: "clear", target: element("stock-api"), field: "items" }, '"items" cannot be changed here.'],
    [{ op: "clear", target: element("stock-api"), field: "name" }, "name of this system: Required field is missing."],
    [{ op: "remove", target: element("nobody") }, 'No element has the id "nobody".'],
    [{ op: "remove", target: { kind: "diagram" } }, "The diagram itself cannot be removed."],
    [{ op: "add", parent: "create-order", element: { type: "tool", name: "x" } }, "Only a system has items"],
    [{ op: "connect", from: "stock-api", to: "nobody" }, 'No element has the id "nobody".'],
    [{ op: "place", layout: { nobody: { x: 1, y: 1 } } }, 'No element has the id "nobody".'],
  ];
  for (const [operation, reason] of refusals) {
    const answer = await apply(set("stack", "Rust"), operation);
    expect(answer).toMatchObject({ status: 422, messages: [expect.stringContaining(reason)] });
  }
  expect(text()).toBe(ordersText);
});

test("of two changes that arrive together for the same file, only one is written", async () => {
  const { post, read, text } = await serve(ordersFolder());
  const { revision } = await read();
  const change = (value: string) =>
    post("/api/operations", { revision, operations: [{ op: "set", target: element("stock-api"), field: "stack", value }] });
  const answers = await Promise.all(["Rust", "Java", "Zig"].map(change));
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
  const saved = answers.find(({ status }) => status === 200);
  expect(text()).toBe(saved.source);
  for (const { status, current } of answers) if (status === 409) expect(current).toEqual(await read());
});

test("a file with bytes that are not text is not changed", async () => {
  const folder = tempFolder();
  const path = join(folder, "test.boxspec.json");
  // "é" as old Windows editors write it. Read as UTF-8, it is lost.
  const bytes = Buffer.from(JSON.stringify({ formatVersion: 1, name: "é", elements: [] }), "latin1");
  writeFileSync(path, bytes);
  const { apply } = await serve(folder, "test.boxspec.json");
  expect(await apply({ op: "add", element: { type: "system", name: "a" } })).toMatchObject({
    status: 422,
    messages: ["The file is not saved as UTF-8, so changing it here would damage some letters. Save it as UTF-8 first."],
  });
  expect(readFileSync(path).equals(bytes)).toBe(true);
});

test("an export among many changes has all of one of them, and never half", async () => {
  const folder = ordersFolder();
  const { url } = await serveCanvas(folder);
  const headers = { "X-Boxspec-Token": tokenOf(url) };
  const post = (path: string, content: object) => call(url, { path, method: "POST", headers, body: JSON.stringify(content) });
  let { revision } = JSON.parse((await call(url, { headers })).body);
  const stack = (id: string, value: string) => ({ op: "set", target: { kind: "element", id }, field: "stack", value });
  let exports = 0;
  for (let count = 0; count < 12; count++) {
    const operations = [stack("orders-api", `Stack ${count}`), stack("stock-api", `Stack ${count}`)];
    const [saved, exported] = await Promise.all([
      post("/api/operations", { revision, operations }),
      post("/api/export", { revision }),
    ]);
    expect(saved.status).toBe(200);
    expect([200, 409]).toContain(exported.status);
    ({ revision } = JSON.parse(saved.body));
    if (count % 2 === 0) expect((await post("/api/export", { revision })).status).toBe(200);
    if (exported.status !== 200 && count % 2 !== 0) continue;
    exports++;
    const files = filesIn(join(folder, "export"));
    const [one, other] = ["orders-api", "stock-api"].map((name) => /Stack \d+/.exec(files[`systems/${name}.md`]!)?.[0]);
    expect(one).toBe(other);
  }
  expect(exports).toBeGreaterThan(5);
});
