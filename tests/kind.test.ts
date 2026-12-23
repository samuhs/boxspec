import { expect, test } from "vitest";
import { block, boxspec, decidedFiles, errorLines, exportedFiles, header, tempFolder, writeDiagram } from "./cli.js";

/** A system to build that uses an existing one and a component of a third one, with a known kind and others of the author. */
const shop = {
  elements: [
    {
      id: "mailer",
      type: "system",
      name: "mailer",
      kind: "worker",
      stack: "Go",
      repository: "mailer",
      items: [{ id: "sender", type: "component", name: "Sender", kind: "cron", responsibility: "envia e-mails" }],
    },
    {
      id: "crm",
      type: "system",
      name: "crm",
      kind: "SaaS de vendas",
      status: "existing",
      items: [{ id: "sync", type: "component", name: "Sync", kind: "dag" }],
    },
    {
      id: "billing",
      type: "system",
      name: "billing",
      kind: "api",
      items: [{ id: "charger", type: "component", name: "Charger", kind: "agent", responsibility: "cobra" }],
    },
  ],
  relations: [
    { id: "r1", from: "sender", to: "sync" },
    { id: "r2", from: "sender", to: "charger" },
  ],
};

test("the kind of a system or component is in the export", () => {
  const files = decidedFiles(shop);
  const mailer = "Status: build | Kind: worker | Stack: Go | Repo: mailer";
  const crm = "### crm\nStatus: existing | Kind: SaaS de vendas\n";
  // Its own data, and what it uses on the other side.
  expect(files["systems/mailer.md"]).toContain(`\n\n${mailer}\n`);
  expect(files["systems/mailer.md"]).toContain(crm);
  expect(files["systems/billing.md"]).toContain("\n\nStatus: build | Kind: api\n");
  for (const path of ["overview.md", "integration.md"]) {
    expect(files[path]).toContain(`### mailer\n${mailer}\n`);
    expect(files[path]).toContain(crm);
    expect(files[path]).toContain("### billing\nStatus: build | Kind: api\n");
  }

  // A component, where it is described and in the contract of who uses it.
  expect(block(files["systems/mailer.md"], "### Sender")).toContain("### Sender\n- Kind: cron\n- Responsibility: envia e-mails\n");
  expect(block(files["systems/billing.md"], "### Charger")).toBe("### Charger\n- Kind: agent\n- Responsibility: cobra");
  expect(block(files["overview.md"], "#### Sync")).toBe("#### Sync\n- Kind: dag");
  for (const path of ["systems/mailer.md", "overview.md", "integration.md"]) {
    expect(block(files[path], "### mailer Sender -> crm Sync")).toBe("### mailer Sender -> crm Sync\n- Kind: dag");
  }
  for (const path of ["systems/mailer.md", "systems/billing.md", "overview.md", "integration.md"]) {
    const contract = "### mailer Sender -> billing Charger";
    expect(block(files[path], contract)).toBe(`${contract}\n- Kind: agent\n- Responsibility: cobra`);
  }
});

test("a diagram without kind gives the same export and no open decision", () => {
  const system = { id: "a", type: "system", name: "api", stack: "Go" };
  const component = { id: "c", type: "component", name: "Cart", responsibility: "soma" };
  expect(exportedFiles({ elements: [{ ...system, items: [component] }] })).toEqual({
    "systems/api.md": `# api\n${header}\n\nStatus: build | Stack: Go\n\n## Build\n### Cart\n- Responsibility: soma\n`,
    "overview.md": `# Test\n${header}\n\n## Systems\n### api\nStatus: build | Stack: Go\n`,
  });
});

const withKind = (type: string) => ({ id: "x", type, name: "x", kind: "worker" });

test.each<[place: string, path: string, diagram: object]>([
  ...["endpoint", "tool", "database", "queue"].map((type): [string, string, object] => [
    `${type} of a system`,
    "elements[0].items[0].kind",
    { elements: [{ id: "s", type: "system", name: "s", items: [withKind(type)] }] },
  ]),
  ["shared database", "elements[0].kind", { elements: [withKind("database")] }],
  ["shared queue", "elements[0].kind", { elements: [withKind("queue")] }],
])("kind is refused where it has no meaning: %s", (_, path, diagram) => {
  const folder = tempFolder();
  writeDiagram(folder, { formatVersion: 1, name: "Test", ...diagram });
  const { status, stderr } = boxspec(folder, "validate", "test.boxspec.json");
  expect(status).toBe(1);
  expect(errorLines(stderr)).toEqual([expect.stringContaining(`${path}: Unknown field. `)]);
});
