import { Ajv2020 } from "ajv/dist/2020.js";
import { boxspec, readInRepo, tempFolder, writeDiagram } from "./cli.js";

export const publishedSchema = readInRepo("schema/boxspec.schema.json");
// zod puts some patterns next to a "$ref" that has the type, which Ajv would warn about.
const matchesSchema = new Ajv2020({ strictTypes: false }).compile(JSON.parse(publishedSchema));

/** Whether `boxspec validate` and the published JSON Schema accept the same diagram. */
export function verdicts(diagram: object): { validate: boolean; schema: boolean } {
  const folder = tempFolder();
  writeDiagram(folder, diagram);
  return {
    validate: boxspec(folder, "validate", "test.boxspec.json").status === 0,
    schema: matchesSchema(diagram),
  };
}
