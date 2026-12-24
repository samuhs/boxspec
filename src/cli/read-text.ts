import { readFileSync } from "node:fs";

export function readText(path: string): string {
  return readFileSync(path, "utf8").replace(/^\uFEFF/, ""); // Windows editors may add this invisible mark.
}
