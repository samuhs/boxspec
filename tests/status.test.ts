import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { block, boxspec, decidedFiles, errorLines, exportedFiles, filesIn, header, tempFolder, writeDiagram } from "./cli.js";

test("the status of a system is shown in its file and in the overview, and is build when omitted", () => {
  const files = decidedFiles({
    elements: [
      { id: "a", type: "system", name: "Orders", status: "change", stack: "Go" },
      { id: "b", type: "system", name: "Stock", status: "build" },
      { id: "c", type: "system", name: "Mail" },
    ],
  });
  expect(files).toEqual({
    "systems/orders.md": `# Orders\n${header}\n\nStatus: change | Stack: Go\n`,
    "systems/stock.md": `# Stock\n${header}\n\nStatus: build\n`,
    "systems/mail.md": `# Mail\n${header}\n\nStatus: build\n`,
    "overview.md": `# Test\n${header}\n\n## Systems\n### Orders\nStatus: change | Stack: Go\n\n### Stock\nStatus: build\n\n### Mail\nStatus: build\n`,
  });
});

/** The errors of a diagram that must be invalid, without the position. */
function errorsOf(elements: object[]): string[] {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", elements });
  const { status, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect(status).toBe(1);
  return errorLines(stderr);
}

test("an unknown status is an error, in a system or in an item", () => {
  const item = { id: "e", type: "endpoint", name: "GET /", status: null };
  expect(errorsOf([{ id: "a", type: "system", name: "Orders", status: "done", items: [item] }])).toEqual([
    "elements[0].status: Unknown status. Use one of: build, change, existing.",
    "elements[0].items[0].status: Unknown status. Use one of: build, change, existing.",
  ]);
});

test("items go to the section of their status, inherited from the system unless they have their own", () => {
  const items = [
    { id: "e1", type: "endpoint", name: "GET /old", status: "existing", notes: ["usado pelo app"] },
    { id: "e2", type: "endpoint", name: "GET /inherited" },
    { id: "e3", type: "endpoint", name: "POST /new", status: "build" },
    { id: "c1", type: "component", name: "Rules", status: "change" },
  ];
  const files = decidedFiles({ elements: [{ id: "a", type: "system", name: "Orders", status: "change", items }] });
  expect(files["systems/orders.md"]).toBe(
    [
      "# Orders",
      header,
      "",
      "Status: change",
      "",
      "## Build",
      "### POST /new",
      "- Protocol: HTTP",
      "",
      "## Change",
      "### GET /inherited",
      "- Protocol: HTTP",
      "",
      "### Rules",
      "",
      "## Do not modify",
      "### GET /old",
      "- Protocol: HTTP",
      "- Business note: usado pelo app",
      "",
    ].join("\n"),
  );
});

test("an existing system has no file of its own, only its data and business notes in the overview", () => {
  const files = decidedFiles({
    elements: [
      { id: "a", type: "system", name: "Orders", notes: ["só web"] },
      { id: "p", type: "system", name: "Payments", status: "existing", stack: "SaaS", notes: ["cobra por chamada"] },
    ],
  });
  expect(files).toEqual({
    "systems/orders.md": `# Orders\n${header}\n\nStatus: build\n\n- Business note: só web\n`,
    "overview.md": `# Test\n${header}\n\n## Systems\n### Orders\nStatus: build\n\n### Payments\nStatus: existing | Stack: SaaS\n- Business note: cobra por chamada\n`,
  });
});

test("the overview has everything about the items of an existing system, even those no other system uses", () => {
  const files = decidedFiles({
    elements: [
      {
        id: "p",
        type: "system",
        name: "Payments",
        status: "existing",
        notes: ["serviço de terceiros"],
        items: [
          { id: "p1", type: "component", name: "Webhooks", responsibility: "avisa", notes: ["tenta 5 vezes\nem 1 h"] },
          { id: "p2", type: "endpoint", name: "GET /balance", output: [{ name: "total" }] },
        ],
      },
      { id: "o", type: "system", name: "Orders" },
    ],
    relations: [
      { id: "r1", from: "p1", to: "p2", notes: ["uma vez por dia"] },
      { id: "r2", from: "p", to: "p1", sync: false },
      { id: "r3", from: "p1", to: "o" },
    ],
  });
  expect(files["overview.md"]).toBe(
    [
      "# Test",
      header,
      "",
      "## Systems",
      "### Payments",
      "Status: existing",
      "- Relations: Webhooks (async)",
      "- Business note: serviço de terceiros",
      "",
      "#### Webhooks",
      "- Responsibility: avisa",
      "- Relations: GET /balance; Orders",
      "- Business note for GET /balance: uma vez por dia",
      "- Business note:",
      "",
      "```text",
      "tenta 5 vezes",
      "em 1 h",
      "```",
      "",
      "#### GET /balance",
      "- Protocol: HTTP",
      "- Output: total",
      "",
      "### Orders",
      "Status: build",
      "",
      "## Relations",
      "- Payments Webhooks -> Orders",
      "",
      "## Contracts",
      "### Payments Webhooks -> Orders",
      "",
    ].join("\n"),
  );
});

test("what a system uses and already exists is listed as not to be modified, and its contract stays the same", () => {
  const files = decidedFiles({
    elements: [
      {
        id: "p",
        type: "system",
        name: "Payments",
        status: "existing",
        notes: ["serviço de terceiros"],
        items: [
          { id: "p1", type: "endpoint", name: "POST /charges", errors: ["402: recusado"] },
          { id: "p2", type: "endpoint", name: "POST /refunds" },
        ],
      },
      {
        id: "s",
        type: "system",
        name: "Stock",
        status: "change",
        items: [
          { id: "s1", type: "endpoint", name: "GET /stock", status: "existing" },
          { id: "s2", type: "endpoint", name: "POST /holds", status: "build" },
          { id: "s3", type: "endpoint", name: "GET /unused", status: "existing" },
        ],
      },
      {
        id: "o",
        type: "system",
        name: "Orders",
        items: [{ id: "o1", type: "component", name: "Legacy", status: "existing" }],
      },
      { id: "m", type: "system", name: "Mail", status: "existing" },
      { id: "x", type: "system", name: "Unrelated", status: "existing" },
    ],
    relations: [
      { id: "r1", from: "o", to: "s1" },
      { id: "r2", from: "o", to: "s2" },
      { id: "r3", from: "o", to: "p1" },
      { id: "r4", from: "o1", to: "p2" },
      { id: "r5", from: "m", to: "o", protocol: "webhook" },
      { id: "r6", from: "o", to: "s1", protocol: "gRPC" },
    ],
  });
  const contracts = files["systems/orders.md"]?.split("\n## Contracts\n")[1];
  expect(files["systems/orders.md"]).toContain(
    [
      "",
      "## Do not modify",
      "### Legacy",
      "- Relations: Payments POST /refunds",
      "",
      "### Payments",
      "Status: existing",
      "- Business note: serviço de terceiros",
      "",
      "### Stock GET /stock",
      "",
      "### Mail",
      "Status: existing",
      "",
      "## Contracts",
      "### Orders -> Stock GET /stock",
      "",
    ].join("\n"),
  );
  expect(contracts).toContain(
    "### Orders -> Payments POST /charges\n- Protocol: HTTP\n- Errors:\n  - 402: recusado\n",
  );
  expect(files["overview.md"]?.split("\n## Contracts\n")[1]).toBe(contracts);
  expect(Object.keys(files)).toEqual(["integration.md", "overview.md", "systems/orders.md", "systems/stock.md"]);
  expect(files["systems/stock.md"]).toContain('\n### Orders -> Stock GET /stock\n- Protocol: see "Open decisions"\n');
});

test("an existing system shows its requirements, custom fields and tools where it is a dependency and in the overview", () => {
  const files = exportedFiles({
    elements: [
      { id: "a", type: "system", name: "Support" },
      {
        id: "c",
        type: "system",
        name: "Crm",
        status: "existing",
        requirements: [{ name: "p95", value: "1 s" }],
        customFields: [{ name: "Plano", value: "gratuito" }],
        notes: ["serviço de terceiros"],
        items: [{ id: "t", type: "tool", name: "find_client", description: "busca cliente" }],
      },
    ],
    relations: [{ id: "r", from: "a", to: "t" }],
  });
  const crm = [
    "### Crm",
    "Status: existing",
    "Requirements: p95 1 s",
    '- Custom field "Plano": gratuito',
    "- Business note: serviço de terceiros",
  ].join("\n");
  expect(Object.keys(files)).toEqual(["integration.md", "overview.md", "systems/support.md"]);
  expect(files["systems/support.md"]).toContain(`\n## Do not modify\n${crm}\n\n## Contracts\n`);
  expect(block(files["overview.md"], "### Crm")).toBe(crm);
  expect(block(files["overview.md"], "#### find_client")).toBe(
    "#### find_client\n- Type: tool\n- Description: busca cliente\n- Used by: Support",
  );
  const contract =
    "### Support -> Crm find_client\n- Used by: Support\n- Type: tool\n- Description: busca cliente\n- Requirements: p95 1 s";
  for (const content of Object.values(files)) expect(block(content, "### Support -> Crm find_client")).toBe(contract);
});

test("a tool goes to the section of its status", () => {
  const items = [
    { id: "t1", type: "tool", name: "find" },
    { id: "t2", type: "tool", name: "cancel", status: "build" },
  ];
  const files = exportedFiles({ elements: [{ id: "a", type: "system", name: "Orders", status: "change", items }] });
  expect(files["systems/orders.md"]).toContain("\n## Build\n### cancel\n- Type: tool\n\n## Change\n### find\n- Type: tool\n");
});

test("an existing system can have the same name as another one, because it has no file to collide", () => {
  const files = exportedFiles({
    elements: [
      { id: "old", type: "system", name: "Orders", status: "existing" },
      { id: "new", type: "system", name: "orders" },
      { id: "older", type: "system", name: "Orders", status: "existing" },
    ],
  });
  expect(Object.keys(files)).toEqual(["overview.md", "systems/orders.md"]);
});

test("an item to build or change inside an existing system is an error, because no file would show it", () => {
  const items = ["build", "change", "existing"].map((status) => ({
    id: status,
    type: "component",
    name: status,
    status,
  }));
  const message =
    "An existing system gets no file, so nobody would see this work. Set elements[0].status to change, or this one to existing.";
  expect(errorsOf([{ id: "a", type: "system", name: "Orders", status: "existing", items }])).toEqual([
    `elements[0].items[0].status: ${message}`,
    `elements[0].items[1].status: ${message}`,
  ]);
});

test("a system that becomes existing leaves its old file, with a warning", () => {
  const folder = tempFolder();
  const write = (status: string) =>
    writeDiagram(folder, {
      formatVersion: 1,
      name: "Test",
      elements: [{ id: "a", type: "system", name: "Orders", status }],
    });
  write("change");
  boxspec(folder, "export", "test.boxspec.json");
  const before = filesIn(join(folder, "export"));

  write("existing");
  expect(boxspec(folder, "export", "test.boxspec.json")).toEqual({
    status: 0,
    stdout: "Wrote export/overview.md\n",
    stderr:
      "Warning: export/systems/orders.md is not part of this export and was kept as it was. Delete it if you no longer need it.\n",
  });
  expect(filesIn(join(folder, "export"))).toEqual({
    "boxspec-source.json": before["boxspec-source.json"],
    "systems/orders.md": before["systems/orders.md"],
    "overview.md": `# Test\n${header}\n\n## Systems\n### Orders\nStatus: existing\n`,
  });
});

test("a diagram with only existing systems exports just the overview", () => {
  const files = exportedFiles({ elements: [{ id: "a", type: "system", name: "Orders", status: "existing" }] });
  expect(files).toEqual({ "overview.md": `# Test\n${header}\n\n## Systems\n### Orders\nStatus: existing\n` });
});

test("export writes the expected files for a diagram with the three statuses and a third-party system", () => {
  const fixture = fileURLToPath(new URL("./fixtures/status/", import.meta.url));
  const folder = tempFolder();
  cpSync(join(fixture, "status.boxspec.json"), join(folder, "status.boxspec.json"));
  expect(boxspec(folder, "export", "status.boxspec.json")).toEqual({
    status: 0,
    stdout:
      "Wrote export/boxspec-source.json\nWrote export/systems/orders-api.md\nWrote export/systems/mailer.md\nWrote export/overview.md\nWrote export/integration.md\n",
    stderr: "",
  });
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(fixture, "expected")));
});
