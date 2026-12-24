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

test("an edit says what it created, whatever else it does", async () => {
  const { apply, post, read } = await serve(tempFolder(), "loja.boxspec.json");
  const created = async (...operations: object[]) => (await apply(...operations)).created;
  const shop = { op: "add", element: { type: "system", name: "shop" } };
  expect(await created(shop, { op: "place", layout: { shop: { x: 1, y: 2 } } })).toEqual([element("shop")]);
  // A box and a project can have the same name, and the box goes in the project that is new.
  const putIn = { op: "set", target: element("shop"), field: "project", value: "shop-2" };
  expect(await created({ op: "addProject", name: "shop" }, putIn)).toEqual([{ kind: "project", id: "shop-2" }]);

  // In the order of the operations, with the flow that comes with a shape left to the shape.
  const step = { op: "addShape", shape: "circle", text: "nota", from: "shop" };
  const rates = { op: "add", element: { type: "database", name: "rates" } };
  expect(await created(step, rates, { op: "connect", from: "shop", to: "rates" }, { op: "connect", from: "rates", to: "nota" })).toEqual([
    { kind: "shape", id: "nota" },
    element("rates"),
    { kind: "relation", id: "shop-rates" },
    { kind: "flow", id: "rates-nota" },
  ]);

  expect(await created({ op: "set", target: element("shop"), field: "stack", value: "Go" })).toEqual([]);
  expect(await created({ op: "remove", target: element("rates") })).toEqual([]);
  expect((await post("/api/undo", { revision: (await read()).revision })).created).toBeUndefined();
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

test("shapes are added, linked, changed, placed and removed, each time in its own part of the file", async () => {
  const folder = tempFolder();
  const items = [{ id: "create", type: "endpoint", name: "POST /orders" }];
  const elements = [{ id: "shop", type: "system", name: "shop", items }, { id: "rates", type: "database", name: "rates" }];
  const diagram = { formatVersion: 1, name: "Test", elements };
  writeDiagram(folder, diagram);
  const { apply, text, post, read } = await serve(folder, "test.boxspec.json");
  const now = () => JSON.parse(text());
  const long = "Valida o estoque de cada item do pedido e reserva\nse faltar, para";

  expect(await apply({ op: "addShape", shape: "rectangle", text: long, from: "create" })).toMatchObject({
    status: 200,
    selected: { kind: "shape", id: "valida-o-estoque-de-cada-item" },
    summary: `Added rectangle "${long}" after POST /orders.`,
  });
  expect(await apply({ op: "addShape", shape: "circle", text: "!!" })).toMatchObject({
    selected: { kind: "shape", id: "circle" },
    summary: 'Added circle "!!".',
  });
  const shapes = [
    { id: "valida-o-estoque-de-cada-item", shape: "rectangle", text: long },
    { id: "circle", shape: "circle", text: "!!" },
  ];
  const first = { id: "create-valida-o-estoque-de-cada-item", from: "create", to: "valida-o-estoque-de-cada-item" };
  expect(now()).toEqual({ ...diagram, shapes, flows: [first] });

  // What links two boxes depends on them.
  expect(await apply({ op: "connect", from: "circle", to: "rates" })).toMatchObject({
    selected: { kind: "flow", id: "circle-rates" },
    summary: "Added flow !! -> rates.",
  });
  await apply({ op: "connect", from: "circle", to: "circle" });
  expect((await apply({ op: "connect", from: "create", to: "rates" })).selected).toEqual({ kind: "relation", id: "create-rates" });

  const flow = { kind: "flow", id: "circle-rates" };
  expect((await apply({ op: "set", target: flow, field: "label", value: "sim" })).summary).toBe("Set label of flow !! -> rates to sim.");
  expect((await apply({ op: "clear", target: flow, field: "label" })).summary).toBe("Cleared label of flow !! -> rates.");
  const circle = { kind: "shape", id: "circle" };
  expect((await apply({ op: "set", target: circle, field: "text", value: "fim\nmesmo" })).summary).toBe("Set text of shape !! to fim\nmesmo.");
  expect((await apply({ op: "set", target: circle, field: "shape", value: "diamond" })).summary).toBe("Set shape of shape fim… to diamond.");
  expect((await apply({ op: "place", layout: { circle: { x: 5, y: 6 }, shop: { x: 0, y: 0 } } })).status).toBe(200);
  expect((await apply({ op: "place", layout: { circle: { x: 7, y: 8 } } })).summary).toBe("Moved shape fim… to 7, 8.");
  expect(now()).toMatchObject({ shapes: [shapes[0], { id: "circle", shape: "diamond", text: "fim\nmesmo" }], layout: { circle: { x: 7, y: 8 } } });

  // The flows go with either end, and the shapes stay.
  const before = text();
  expect((await apply({ op: "remove", target: circle })).summary).toBe("Removed shape fim… and 2 flows.");
  expect(now()).toMatchObject({ shapes: [shapes[0]], flows: [first], layout: { shop: { x: 0, y: 0 } } });
  expect(now().layout.circle).toBeUndefined();
  await post("/api/undo", { revision: (await read()).revision });
  expect(text()).toBe(before);
  expect((await apply({ op: "remove", target: element("shop") })).summary).toBe("Removed system shop, 1 item, 1 relation and 1 flow.");
  expect(now().shapes).toHaveLength(2);
  expect((await apply({ op: "remove", target: flow })).summary).toBe("Removed flow fim… -> rates.");
  expect(now().flows).toEqual([{ id: "circle-circle", from: "circle", to: "circle" }]);
});

test("a change to a shape or a flow that the diagram does not accept is refused in plain words", async () => {
  const folder = tempFolder();
  const elements = ["a", "b"].map((id) => ({ id, type: "system", name: id }));
  const diagram = {
    formatVersion: 1,
    name: "Test",
    elements,
    shapes: [{ id: "s", shape: "circle", text: "começa" }],
    flows: [{ id: "f", from: "a", to: "s" }],
  };
  writeDiagram(folder, diagram);
  const { apply, text } = await serve(folder, "test.boxspec.json");
  const before = text();
  const set = (kind: string, id: string, field: string, value: unknown) => ({ op: "set", target: { kind, id }, field, value });
  const refusals: [object, string][] = [
    [set("shape", "s", "text", " "), "text of this shape: This is empty. Write a value."],
    [set("shape", "s", "shape", "star"), "shape of começa: Unknown shape."],
    [set("flow", "f", "label", "a\nb"), "label of this flow: This must be a single line."],
    [set("flow", "f", "to", "b"), 'this flow: No end of this flow is a shape.'],
    [set("shape", "gone", "text", "x"), 'No shape has the id "gone". It may have been removed.'],
    [set("flow", "gone", "label", "x"), 'No flow has the id "gone". It may have been removed.'],
    [{ op: "set", target: { kind: "diagram" }, field: "shapes", value: [] }, '"shapes" cannot be changed here.'],
    [{ op: "clear", target: { kind: "diagram" }, field: "flows" }, '"flows" cannot be changed here.'],
    [{ op: "addShape", shape: "star", text: "x" }, "shape of x: Unknown shape."],
    [{ op: "addShape", shape: "circle", text: "x", from: "gone" }, 'No element has the id "gone". It may have been removed.'],
  ];
  for (const [operation, reason] of refusals) {
    expect(await apply(operation)).toMatchObject({ status: 422, messages: [expect.stringContaining(reason)] });
  }
  expect(text()).toBe(before);
});

test("projects are added, renamed, given to boxes and removed, and no box goes with them", async () => {
  const folder = tempFolder();
  const items = [{ id: "create", type: "endpoint", name: "POST /orders" }];
  const elements = [{ id: "shop", type: "system", name: "shop", items }, { id: "rates", type: "database", name: "rates" }];
  const diagram = { formatVersion: 1, name: "Test", elements, shapes: [{ id: "note", shape: "circle", text: "nota" }] };
  writeDiagram(folder, diagram);
  const { apply, text, post, read } = await serve(folder, "test.boxspec.json");
  const now = () => JSON.parse(text());
  const project = (id: string) => ({ kind: "project", id });
  const put = (target: object, id: string) => ({ op: "set", target, field: "project", value: id });

  expect(await apply({ op: "addProject", name: "Loja" })).toMatchObject({
    status: 200,
    selected: project("loja"),
    summary: "Added project Loja.",
  });
  expect((await apply({ op: "addProject", name: "Loja" })).selected).toEqual(project("loja-2"));
  expect((await apply({ op: "addProject", name: "Rates" })).selected).toEqual(project("rates-2"));
  expect(now().projects).toEqual([
    { id: "loja", name: "Loja" },
    { id: "loja-2", name: "Loja" },
    { id: "rates-2", name: "Rates" },
  ]);
  expect((await apply({ op: "set", target: project("loja-2"), field: "name", value: "Estoque" })).summary).toBe(
    "Renamed project Loja to Estoque.",
  );

  expect((await apply(put(element("shop"), "loja"))).summary).toBe("Put system shop in project Loja.");
  expect((await apply(put({ kind: "shape", id: "note" }, "loja"), put(element("rates"), "loja"))).summary).toBe(
    "Put shape nota in project Loja. Put database rates in project Loja.",
  );
  expect((await apply({ op: "clear", target: element("rates"), field: "project" })).summary).toBe(
    "Took database rates out of project Loja.",
  );
  // What comes after a box is in its project. After an item, in the one of its system.
  await apply({ op: "addShape", shape: "rectangle", text: "passo", from: "create" });
  await apply({ op: "addShape", shape: "rectangle", text: "outro", from: "passo" });
  await apply({ op: "addShape", shape: "rectangle", text: "sem", from: "rates" });
  await apply({ op: "addShape", shape: "rectangle", text: "estoque", project: "loja-2" });
  expect(now().shapes.map(({ id, project }: any) => [id, project])).toEqual([
    ["note", "loja"],
    ["passo", "loja"],
    ["outro", "loja"],
    ["sem", undefined],
    ["estoque", "loja-2"],
  ]);

  await apply({ op: "place", layout: { shop: { x: 1, y: 2 } } });
  const frame = { x: -10, y: -20, width: 500, height: 300 };
  expect((await apply({ op: "place", layout: { loja: frame } })).summary).toBe("Moved project Loja to -10, -20.");
  expect(now().layout).toEqual({ shop: { x: 1, y: 2 }, loja: frame });

  const before = text();
  expect((await apply({ op: "remove", target: project("loja") })).summary).toBe(
    "Removed project Loja. The 4 boxes that were in it stay, in no project.",
  );
  expect(now()).toMatchObject({ elements, layout: { shop: { x: 1, y: 2 } } });
  expect(text()).not.toContain('"loja"');
  expect(now().shapes).toHaveLength(5);
  await post("/api/undo", { revision: (await read()).revision });
  expect(text()).toBe(before);
  expect((await apply({ op: "remove", target: project("rates-2") })).summary).toBe("Removed project Rates.");
  expect((await apply({ op: "remove", target: project("loja-2") })).summary).toBe(
    "Removed project Estoque. The box that was in it stays, in no project.",
  );
});

test("a change to a project that the diagram does not accept is refused in plain words", async () => {
  const folder = tempFolder();
  const items = [{ id: "part", type: "component", name: "Part" }];
  const elements = [{ id: "shop", type: "system", name: "shop", items }];
  writeDiagram(folder, { formatVersion: 1, name: "Test", projects: [{ id: "loja", name: "Loja" }], elements });
  const { apply, text } = await serve(folder, "test.boxspec.json");
  const before = text();
  const refusals: [object, string][] = [
    [{ op: "set", target: element("shop"), field: "project", value: "gone" }, 'No project has the id "gone". It may have been removed.'],
    [{ op: "set", target: element("part"), field: "project", value: "loja" }, "Part is in the project of its system, shop. Change it there."],
    [{ op: "set", target: { kind: "project", id: "loja" }, field: "name", value: " " }, "name of this project: This is empty."],
    [{ op: "set", target: { kind: "project", id: "gone" }, field: "name", value: "x" }, 'No project has the id "gone". It may have been removed.'],
    [{ op: "set", target: { kind: "diagram" }, field: "projects", value: [] }, '"projects" cannot be changed here.'],
    [{ op: "addProject", name: "" }, "name of this project: This is empty."],
    [{ op: "connect", from: "shop", to: "loja" }, 'No element has the id "loja".'],
    [{ op: "addShape", shape: "circle", text: "x", project: "gone" }, 'No project has the id "gone". It may have been removed.'],
  ];
  for (const [operation, reason] of refusals) {
    expect(await apply(operation)).toMatchObject({ status: 422, messages: [expect.stringContaining(reason)] });
  }
  expect(text()).toBe(before);
});

test("a style is written beside the place, in one form, and goes away with what it is of", async () => {
  const folder = tempFolder();
  const items = [{ id: "create", type: "endpoint", name: "POST /orders" }];
  const elements = [{ id: "shop", type: "system", name: "shop", items }, { id: "rates", type: "database", name: "rates" }];
  const diagram = {
    formatVersion: 1,
    name: "Test",
    elements,
    relations: [{ id: "reads", from: "create", to: "rates" }],
    shapes: [{ id: "note", shape: "circle", text: "nota" }],
    flows: [{ id: "starts", from: "create", to: "note" }],
  };
  writeDiagram(folder, { ...diagram, layout: { shop: { x: 1, y: 2, mine: true } } });
  const { apply, text, post, read } = await serve(folder, "test.boxspec.json");
  const now = () => JSON.parse(text());
  const style = (kind: string, id: string, change: object) => ({ op: "style", target: { kind, id }, style: change });
  const original = text();

  expect(await apply(style("element", "shop", { fillColor: " ABC ", lineColor: "rgb(10, 20, 30)", lineType: "dotted" }))).toMatchObject({
    status: 200,
    selected: element("shop"),
    summary: "Changed the style of system shop: fillColor #aabbcc, lineColor #0a141e, lineType dotted.",
  });
  expect(now().layout).toEqual({ shop: { x: 1, y: 2, mine: true, fillColor: "#aabbcc", lineColor: "#0a141e", lineType: "dotted" } });
  expect((await apply(style("element", "shop", { lineType: null, textColor: "1, 2, 3" }))).summary).toBe(
    "Changed the style of system shop: textColor #010203, no lineType.",
  );
  const all = { fillColor: null, lineColor: null, textColor: null, lineType: null, lineWidth: null };
  expect((await apply(style("element", "shop", all))).summary).toBe("Put system shop back to the default style.");
  expect(text()).toBe(original);

  // What has no place gets none, and an arrow never has one.
  await apply(style("element", "create", { fillColor: "#fff" }), style("flow", "starts", { lineWidth: 2 }));
  await apply(style("relation", "reads", { lineColor: "#123456" }), style("shape", "note", { lineWidth: 1 }));
  expect(now().layout).toEqual({
    shop: { x: 1, y: 2, mine: true },
    create: { fillColor: "#ffffff" },
    starts: { lineWidth: 2 },
    reads: { lineColor: "#123456" },
    note: { lineWidth: 1 },
  });
  await apply({ op: "remove", target: { kind: "relation", id: "reads" } });
  expect(Object.keys(now().layout)).toEqual(["shop", "create", "starts", "note"]);
  await apply({ op: "remove", target: { kind: "shape", id: "note" } });
  expect(Object.keys(now().layout)).toEqual(["shop", "create"]);
  await post("/api/undo", { revision: (await read()).revision });
  await apply({ op: "remove", target: { kind: "flow", id: "starts" } });
  expect(Object.keys(now().layout)).toEqual(["shop", "create", "note"]);
  await apply({ op: "remove", target: element("shop") });
  expect(now().layout).toEqual({ note: { lineWidth: 1 } });
  // The last style takes the whole layout with it.
  await apply(style("shape", "note", all));
  expect(now().layout).toBeUndefined();
});

test("a style that cannot be drawn is refused in plain words, and nothing else reaches the file", async () => {
  const folder = tempFolder();
  const elements = ["a", "b"].map((id) => ({ id, type: "system", name: id }));
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements, relations: [{ id: "r", from: "a", to: "b" }] });
  const { apply, text } = await serve(folder, "test.boxspec.json");
  const before = text();
  const style = (target: object, change: object) => ({ op: "style", target, style: change });
  const notColor = (written: string) => `"${written}" is not a color. Use hex, such as #dde8fc, or RGB, such as 10, 20, 30.`;
  const refusals: [object, string][] = [
    [style(element("a"), { fillColor: "red" }), notColor("red")],
    [style(element("a"), { fillColor: "#12" }), notColor("#12")],
    [style(element("a"), { fillColor: "url(//x)" }), notColor("url(//x)")],
    [style(element("a"), { fillColor: "#fff;background:red" }), notColor("#fff;background:red")],
    [style(element("a"), { fillColor: "#fff8" }), "A color cannot be transparent."],
    [style(element("a"), { fillColor: "rgba(1, 2, 3, 0.5)" }), "A color cannot be transparent."],
    [style(element("a"), { fillColor: "1, 2, 256" }), "Each number of an RGB color goes from 0 to 255."],
    [style(element("a"), { lineType: "double" }), "Use one of: solid, dashed, dotted."],
    [style(element("a"), { lineWidth: 0 }), "Use a number from 1 to 8."],
    [style({ kind: "relation", id: "r" }, { fillColor: "#fff" }), "An arrow has no fill."],
    [style({ kind: "diagram" }, { fillColor: "#fff" }), "The diagram itself has no style."],
    [style(element("gone"), { fillColor: "#fff" }), 'No element has the id "gone". It may have been removed.'],
  ];
  for (const [operation, reason] of refusals) {
    expect(await apply(operation)).toMatchObject({ status: 422, messages: [expect.stringContaining(reason)] });
  }
  expect((await apply(style(element("a"), { position: "fixed" }))).status).toBe(400);
  expect(text()).toBe(before);
});
