import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { boxspec, filesIn, tempFolder } from "./cli.js";

const fixture = fileURLToPath(new URL("./fixtures/support/", import.meta.url));

test("export writes the expected files for an agent that uses the tool of another system", () => {
  const folder = tempFolder();
  cpSync(join(fixture, "support.boxspec.json"), join(folder, "support.boxspec.json"));
  expect(boxspec(folder, "export", "support.boxspec.json")).toMatchObject({ status: 0, stderr: "" });
  expect(filesIn(join(folder, "export"))).toEqual(filesIn(join(fixture, "expected")));
});
