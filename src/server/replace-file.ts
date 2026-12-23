import { randomBytes } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants,
  fchmodSync,
  fchownSync,
  fstatSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { errorCode } from "../file-error.js";

/**
 * Puts `after` in the place of `before`, whole or not at all. Gives false, and changes nothing,
 * if the file no longer has `before`. A link goes on pointing to the same file.
 */
export function replaceFile(path: string, before: Buffer, after: Buffer): boolean {
  const target = realpathSync(path);
  // Taking the place of a file only asks for permission on its folder, so this looks at the file itself.
  explain(() => accessSync(target, constants.W_OK), "the file is read-only. Check its permissions.");
  const temporary = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString("hex")}.tmp`);
  const file = explain(
    () => openSync(temporary, "wx", 0o600),
    "its folder does not allow changes. Check its permissions.",
  );
  try {
    try {
      explain(() => writeFileSync(file, after));
      copyAccess(statSync(target), file);
      explain(() => fsyncSync(file)); // Otherwise a power cut could leave the new name with nothing in it.
    } finally {
      closeSync(file);
    }
    // As late as possible: whoever else writes here does not wait for us.
    if (!readFileSync(target).equals(before)) return false;
    explain(() => renameSync(temporary, target), "its folder does not allow changes. Check its permissions.");
    return true;
  } finally {
    rmSync(temporary, { force: true }); // Only still there if it did not take the place of the file.
  }
}

/** Whoever could read or change the file still can, and nobody else. */
function copyAccess({ uid, gid, mode }: Stats, file: number): void {
  const own = fstatSync(file);
  const isGroupKept = own.gid === gid || changeOwner(file, own.uid, gid);
  if (own.uid !== uid) changeOwner(file, uid, isGroupKept ? gid : own.gid);
  // What the old group could do is not for another one.
  fchmodSync(file, isGroupKept ? mode : mode & ~0o070);
}

/** Gives false if this user cannot give the file away. */
function changeOwner(file: number, uid: number, gid: number): boolean {
  try {
    fchownSync(file, uid, gid);
    return true;
  } catch {
    return false;
  }
}

/** Says what the author can do about an error of the disk. */
function explain<Result>(action: () => Result, notAllowed = "the disk does not allow changes to it."): Result {
  try {
    return action();
  } catch (error) {
    const code = errorCode(error);
    if (code === "EACCES" || code === "EPERM") throw new Error(notAllowed);
    if (code === "EROFS") throw new Error("the disk is read-only.");
    if (code === "ENOSPC" || code === "EDQUOT") throw new Error("the disk is full. Free some space.");
    throw error;
  }
}
