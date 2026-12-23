import { chmodSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { boxspec, filesIn, inRepo, tempFolder, writeDiagram } from "./cli.js";

const diagram = (name: string, ...systems: string[]) => ({
  formatVersion: 1,
  name,
  elements: systems.map((system) => ({ id: system, type: "system", name: system })),
});

/** What the CLI shows when `export/` belongs to `first`. */
const refusal = (first: string, second: string) =>
  [
    `export belongs to another diagram, "${first}". Exporting "${second}" could overwrite its files. Nothing was exported.`,
    "",
    `- If both diagrams are in use, move "${second}" to a folder of its own and export it there.`,
    `- If "${first}" was renamed or is no longer used, delete export/boxspec-source.json and export again.`,
    "",
  ].join("\n");

test.each([
  ["the same system names", ["api"]],
  ["other system names", ["billing"]],
  ["no systems", []],
])("a second diagram in the same folder, with %s, is refused and changes no file", (_, systems) => {
  const folder = tempFolder();
  writeDiagram(folder, diagram("First", "api"), "first.boxspec.json");
  writeDiagram(folder, diagram("Second", ...systems), "second.boxspec.json");
  expect(boxspec(folder, "export", "first.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  const before = filesIn(folder);

  expect(boxspec(folder, "export", "second.boxspec.json")).toEqual({
    status: 1,
    stdout: "",
    stderr: refusal("first.boxspec.json", "second.boxspec.json"),
  });
  expect(filesIn(folder)).toEqual(before);
  expect(filesIn(join(folder, "export"))["overview.md"]).toContain("# First\n");
});

/** A folder where "first.boxspec.json" was exported. */
function exportedFolder(): string {
  const folder = tempFolder();
  writeDiagram(folder, diagram("First", "api"), "first.boxspec.json");
  expect(boxspec(folder, "export", "first.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  return folder;
}

const unknownSource = (reason: string) =>
  [
    `Cannot tell which diagram export belongs to: export/boxspec-source.json ${reason} Nothing was exported.`,
    "",
    '- If export belongs to "first.boxspec.json", rename or delete export/boxspec-source.json and export again.',
    '- Otherwise, move "first.boxspec.json" to a folder of its own and export it there.',
    "",
  ].join("\n");

test.each([
  "",
  "<<<<<<< HEAD",
  "null",
  "[]",
  "{}",
  '{ "diagram": 1 }',
  '{ "diagram": "" }',
  '{ "diagram": "../first.boxspec.json" }',
])("a damaged source, such as %j, is refused and changes no file", (content) => {
  const folder = exportedFolder();
  writeFileSync(join(folder, "export", "boxspec-source.json"), content);
  const before = filesIn(folder);
  expect(boxspec(folder, "export", "first.boxspec.json")).toEqual({
    status: 1,
    stdout: "",
    stderr: unknownSource("does not have the file name of a diagram."),
  });
  expect(filesIn(folder)).toEqual(before);
});

test("a source that is a folder is refused without a stack trace", () => {
  const folder = exportedFolder();
  const source = join(folder, "export", "boxspec-source.json");
  rmSync(source);
  mkdirSync(source);
  const before = filesIn(folder);
  expect(boxspec(folder, "export", "first.boxspec.json")).toEqual({
    status: 1,
    stdout: "",
    stderr: unknownSource("cannot be read (EISDIR)."),
  });
  expect(filesIn(folder)).toEqual(before);
});

test.skipIf(process.getuid?.() === 0)("a source without read permission is refused without a stack trace", () => {
  const folder = exportedFolder();
  const source = join(folder, "export", "boxspec-source.json");
  chmodSync(source, 0o000);
  const result = boxspec(folder, "export", "first.boxspec.json");
  chmodSync(source, 0o644);
  expect(result).toEqual({ status: 1, stdout: "", stderr: unknownSource("cannot be read (EACCES).") });
});

test("the same diagram can be exported again after its content, project name and systems change", () => {
  const folder = exportedFolder();
  const source = filesIn(join(folder, "export"))["boxspec-source.json"];
  expect(source).toBe('{\n  "diagram": "first.boxspec.json"\n}\n');
  writeDiagram(folder, diagram("Renamed project", "worker"), "first.boxspec.json");
  expect(boxspec(folder, "export", "first.boxspec.json")).toEqual({
    status: 0,
    stdout: "Wrote export/systems/worker.md\nWrote export/overview.md\n",
    stderr:
      "Warning: export/systems/api.md is not part of this export and was kept as it was. Delete it if you no longer need it.\n",
  });
  const files = filesIn(join(folder, "export"));
  expect(files["overview.md"]).toContain("# Renamed project\n");
  expect(files["boxspec-source.json"]).toBe(source);
});

test("the path used to reach the diagram does not matter, nor where its folder is", () => {
  const folder = exportedFolder();
  const before = filesIn(folder);
  expect(boxspec(folder, "export", join(folder, "first.boxspec.json"))).toMatchObject({ status: 0, stderr: "" });
  expect(boxspec(join(folder, "export"), "export", "../first.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(folder)).toEqual(before);

  const moved = join(tempFolder(), "moved");
  cpSync(folder, moved, { recursive: true });
  expect(boxspec(moved, "export", "first.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(moved)).toEqual(before);
});

test("an export without a source, from an earlier version, is updated and gains it", () => {
  const folder = exportedFolder();
  const source = join(folder, "export", "boxspec-source.json");
  const before = filesIn(folder);
  rmSync(source);
  expect(boxspec(folder, "export", "first.boxspec.json")).toEqual({
    status: 0,
    stdout: "Wrote export/boxspec-source.json\nWrote export/systems/api.md\nWrote export/overview.md\n",
    stderr: "",
  });
  expect(filesIn(folder)).toEqual(before);
});

test("a renamed diagram is refused, and the way out in the message works without losing files", () => {
  const folder = exportedFolder();
  writeFileSync(join(folder, "export", "systems", "notes.txt"), "do autor");
  const renamed = 'pedidos "novos" ção.boxspec.json';
  renameSync(join(folder, "first.boxspec.json"), join(folder, renamed));
  const before = filesIn(join(folder, "export"));
  expect(boxspec(folder, "export", renamed)).toEqual({
    status: 1,
    stdout: "",
    stderr: refusal("first.boxspec.json", 'pedidos \\"novos\\" ção.boxspec.json'),
  });
  expect(filesIn(join(folder, "export"))).toEqual(before);

  rmSync(join(folder, "export", "boxspec-source.json"));
  expect(boxspec(folder, "export", renamed)).toMatchObject({ status: 0, stderr: "" });
  const after = filesIn(join(folder, "export"));
  expect(JSON.parse(after["boxspec-source.json"]!)).toEqual({ diagram: renamed });
  expect({ ...after, "boxspec-source.json": "" }).toEqual({ ...before, "boxspec-source.json": "" });
  expect(boxspec(folder, "export", renamed)).toMatchObject({ status: 0, stderr: "" });
});

test("validate accepts a second diagram in the same folder", () => {
  const folder = exportedFolder();
  writeDiagram(folder, diagram("Second"), "second.boxspec.json");
  const before = filesIn(folder);
  expect(boxspec(folder, "validate", "second.boxspec.json")).toEqual({
    status: 0,
    stdout: "second.boxspec.json is valid.\n",
    stderr: "",
  });
  expect(filesIn(folder)).toEqual(before);
});

test("an empty diagram writes no source", () => {
  const folder = tempFolder();
  writeDiagram(folder, diagram("Empty"), "empty.boxspec.json");
  expect(boxspec(folder, "export", "empty.boxspec.json").status).toBe(0);
  expect(Object.keys(filesIn(folder))).toEqual(["empty.boxspec.json"]);
});

test("composed and decomposed accents are the same file name", () => {
  const folder = tempFolder();
  const name = "ação.boxspec.json";
  writeDiagram(folder, diagram("First", "api"), name.normalize("NFD"));
  expect(boxspec(folder, "export", name.normalize("NFD"))).toMatchObject({ status: 0, stderr: "" });
  const before = filesIn(join(folder, "export"));
  expect(JSON.parse(before["boxspec-source.json"]!)).toEqual({ diagram: name.normalize("NFC") });

  renameSync(join(folder, name.normalize("NFD")), join(folder, name.normalize("NFC")));
  expect(boxspec(folder, "export", name.normalize("NFC"))).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(join(folder, "export"))).toEqual(before);
});

const ignoresCase = existsSync(inRepo("PACKAGE.JSON"));

test.runIf(ignoresCase)("on a disk that ignores case, the source has the name as it is on disk", () => {
  const folder = tempFolder();
  writeDiagram(folder, diagram("First", "api"), "first.boxspec.json");
  const source = () => JSON.parse(filesIn(join(folder, "export"))["boxspec-source.json"]!).diagram;
  expect(boxspec(folder, "export", "FIRST.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(source()).toBe("first.boxspec.json");
  expect(boxspec(folder, "export", "First.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(source()).toBe("first.boxspec.json");

  renameSync(join(folder, "first.boxspec.json"), join(folder, "First.boxspec.json"));
  expect(boxspec(folder, "export", "first.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(source()).toBe("First.boxspec.json");
});

test.skipIf(ignoresCase)("on a disk that keeps case apart, names that differ only in case are two diagrams", () => {
  const folder = exportedFolder();
  writeDiagram(folder, diagram("Second", "api"), "First.boxspec.json");
  expect(boxspec(folder, "export", "First.boxspec.json")).toMatchObject({
    status: 1,
    stderr: refusal("first.boxspec.json", "First.boxspec.json"),
  });
});
