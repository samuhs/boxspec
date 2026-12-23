import { randomBytes } from "node:crypto";
import { closeSync, fchmodSync, fsyncSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * Puts `after` in the place of `before`, whole or not at all. Gives false, and changes nothing,
 * if the file no longer has `before`. A link goes on pointing to the same file.
 */
export function replaceFile(path: string, before: Buffer, after: Buffer): boolean {
  const target = realpathSync(path);
  const { mode } = statSync(target);
  const temporary = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString("hex")}.tmp`);
  const file = openSync(temporary, "wx", 0o600);
  try {
    try {
      writeFileSync(file, after);
      fchmodSync(file, mode);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
    // As late as possible: whoever else writes here does not wait for us.
    if (!readFileSync(target).equals(before)) return false;
    renameSync(temporary, target);
    return true;
  } finally {
    rmSync(temporary, { force: true }); // Only still there if it did not take the place of the file.
  }
}
