import { cpSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { serveCanvas } from "./canvas/canvas.js";
import { boxspec, filesIn, ordersExample, readInRepo, tempFolder, writeDiagram } from "./cli.js";
import { publishedSchema, verdicts } from "./published-schema.js";

const guide = readInRepo("docs/guia-do-formato.md");
const blocks = (language: string) =>
  [...guide.matchAll(/^```(\w+)\n(.*?)^```$/gms)].filter(([, tag]) => tag === language).map(([, , code]) => code!);

test("every diagram in the guide passes the JSON Schema and validate", () => {
  const diagrams = blocks("json");
  expect(diagrams).not.toEqual([]);
  for (const diagram of diagrams) {
    expect(verdicts(JSON.parse(diagram)), diagram).toEqual({ validate: true, schema: true });
  }
});

test("the boxspec commands in the guide work as written", async () => {
  const prefix = "node dist/cli/main.js ";
  const commands = blocks("sh")
    .flatMap((code) => code.split("\n"))
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length).split(" "));
  expect(commands.map(([command]) => command)).toEqual(["validate", "export", "export", "open"]);

  const folder = tempFolder();
  const example = join(folder, "examples", "orders");
  cpSync(join(ordersExample, "orders.boxspec.json"), join(example, "orders.boxspec.json"));
  const [, file] = commands.pop()!;
  for (const command of commands) {
    const result = boxspec(folder, ...command);
    expect(result.status).toBe(0);
    if (!command.includes("agent-compact")) expect(result.stderr).toBe("");
  }
  expect(filesIn(example)).toEqual(filesIn(ordersExample));

  const { url, stop } = await serveCanvas(folder, file);
  expect((await fetch(url)).status).toBe(200);
  expect(await stop()).toBe(0);
});

test("the guide names every field, type and status of the format", () => {
  const names = new Set<string>();
  JSON.parse(publishedSchema, (key, value) => {
    if (key === "properties") for (const name of Object.keys(value)) names.add(name);
    if (key === "const" && typeof value === "string") names.add(value);
    if (key === "enum") for (const name of value) names.add(name);
    return value;
  });
  expect([...names]).toEqual(expect.arrayContaining(["onFailure", "endpoint", "existing"]));
  expect([...names].filter((name) => !guide.includes(`\`${name}\``))).toEqual([]);
});

test("answers recorded as the guide says settle every open decision of the example", () => {
  const diagram = JSON.parse(readInRepo("examples/orders/orders.boxspec.json"));
  const [orders] = diagram.elements;
  const byId = (list: { id: string }[], id: string): any => list.find((entry) => entry.id === id);
  // "error responses not defined": in "errors".
  byId(orders.items, "get-order").errors = ["404: pedido desconhecido"];
  // "destination endpoint not defined": a new endpoint, with its id in "to".
  orders.items.push({
    id: "stock-returned",
    type: "endpoint",
    name: "POST /stock-returned",
    protocol: "webhook",
    input: [{ name: "sku", type: "string", required: true }],
    output: { notApplicable: true },
    errors: { notApplicable: true },
    authentication: "API key",
  });
  const warning = byId(diagram.relations, "stock-warns-orders");
  warning.to = "stock-returned";
  // "failure behavior not defined": in "onFailure".
  warning.onFailure = "tenta de novo por 1 h";
  // "Author's question": the answer in "notes", and the question removed.
  warning.notes.push(`${warning.questions.pop()} sim`);

  const folder = tempFolder();
  writeDiagram(folder, diagram);
  const valid = { status: 0, stdout: "test.boxspec.json is valid.\n", stderr: "" };
  expect(boxspec(folder, "validate", "test.boxspec.json")).toEqual(valid);
});
