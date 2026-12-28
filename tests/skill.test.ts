import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { PALE } from "../src/canvas/paint.js";
import type { Diagram, Operation } from "../src/core/index.js";
import { inRepo, tempFolder } from "./cli.js";
import { connect } from "./mcp-client.js";
import { publishedSchema } from "./published-schema.js";

// The examples of the skill are run by the real server, as an agent would send them.

const FOLDER = inRepo(".claude/skills/boxspec");
const files = Object.fromEntries(
  readdirSync(FOLDER, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".md"))
    .map((path) => [path, readFileSync(join(FOLDER, path), "utf8")]),
);
const skill = files["SKILL.md"]!;
const all = Object.values(files).join("\n");

/** Each JSON block is one edit. */
const editsIn = (text: string): Operation[][] => [...text.matchAll(/^```json\n(.*?)^```$/gms)].map((match) => JSON.parse(match[1]!));

/** What only a newer version of the format knows. */
const usesLineShape = (operations: Operation[]) => JSON.stringify(operations).includes('"lineShape"');

const startsEmpty = (edits: Operation[][]) => JSON.stringify(edits[0]?.[0] ?? {}).includes('"diagramKind"');

test("the frontmatter names the skill and says when to use it", () => {
  const lines = /^---\n(.*?)\n---\n/s.exec(skill)![1]!.split("\n");
  // One plain value in each line, which any reader of YAML takes the same way.
  const fields = Object.fromEntries(lines.map((line) => /^([a-z-]+): ([^"'\s](?:(?!: | #).)*)$/.exec(line)!.slice(1)));
  expect(Object.keys(fields)).toEqual(["name", "description"]);
  expect(fields.name).toBe("boxspec");
  expect(fields.description.length).toBeLessThanOrEqual(1024);
  for (const said of [/draw/i, /map/, /study/, /boxspec/]) expect(fields.description).toMatch(said);
});

test.each(Object.keys(files))("the examples of %s are accepted by the server", async (path) => {
  const own = editsIn(files[path]!);
  expect(own.length).toBeGreaterThan(0);
  // A reference goes on from the drawing of SKILL.md, unless it is of another kind.
  const edits = path === "SKILL.md" || startsEmpty(own) ? own : [...editsIn(skill), ...own];
  const folder = tempFolder();
  const { ok, call } = await connect(folder);
  const diagramPath = "boxspec/shop.boxspec.json";
  let { revision } = await ok("create_diagram", { name: "Shop" });
  const source = () => readFileSync(join(folder, diagramPath), "utf8");

  for (const operations of edits) {
    if (usesLineShape(operations)) {
      expect(operations, "a refusal must take nothing else with it").toHaveLength(1);
      const before = source();
      const { isError, text } = await call("edit_diagram", { path: diagramPath, revision, operations });
      if (isError) {
        expect(text).toContain("lineShape");
        expect(source()).toBe(before);
      } else revision = /[0-9a-f]{64}/.exec(text)![0];
    } else ({ revision } = await ok("edit_diagram", { path: diagramPath, revision, operations }));
  }

  const { text } = await ok("validate_diagram", { path: diagramPath });
  expect(text).toContain("is valid");
  expect(text).not.toContain("Warnings");
  const { relations = [], elements, projects = [] } = JSON.parse(source()) as Diagram;
  const pairs = relations.map(({ from, to }) => `${from} ${to}`);
  expect(new Set(pairs).size).toBe(pairs.length);
  if (!startsEmpty(edits)) {
    expect(projects.length).toBeGreaterThan(1);
    expect(elements.every(({ status }) => status === "existing")).toBe(true);
  }
});

test("every type of box and shape of the format is explained", () => {
  const { $defs } = JSON.parse(publishedSchema) as {
    $defs: Record<string, { properties?: Record<string, { const?: string; enum?: string[] }> }>;
  };
  const types = Object.values($defs).flatMap(({ properties }) => properties?.type?.const ?? []);
  for (const name of [...types, ...$defs.shape!.properties!.shape!.enum!]) expect(all).toContain(`\`${name}\``);
});

test("the colors are the ready ones of the page", () => {
  const ready = PALE.flatMap(({ fill, line }) => [fill, line]);
  const used = all.match(/#[0-9a-f]{6}\b/gi)!;
  expect(used.filter((color) => !ready.includes(color))).toEqual([]);
  for (const color of ready) expect(used).toContain(color);
});

test("every file that the skill points to exists, and none is left out", () => {
  const linked = Object.entries(files).flatMap(([path, text]) =>
    [...text.matchAll(/\]\(([^)#]+\.md)\)/g)].map((match) => join(dirname(path), match[1]!)),
  );
  for (const path of linked) expect(existsSync(join(FOLDER, path)), path).toBe(true);
  expect(Object.keys(files).filter((path) => path !== "SKILL.md" && !linked.includes(path))).toEqual([]);
});
