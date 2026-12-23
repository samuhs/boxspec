// Build step, not part of the CLI: writes the JSON Schema of the diagram format to the given file.
import { writeFileSync } from "node:fs";
import { diagramJsonSchema } from "../core/index.js";

const target = process.argv[2];
if (!target) throw new Error("Usage: node dist/build/json-schema.js <file>");
writeFileSync(target, `${JSON.stringify(diagramJsonSchema(), null, 2)}\n`);
