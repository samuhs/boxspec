export function describeFileError(error: unknown): string {
  const code = errorCode(error);
  if (code === "ENOENT") return "the file does not exist. Check the path.";
  if (code === "EISDIR") return "it is a folder. Pass the path of a file.";
  return error instanceof Error ? error.message : String(error);
}

/** What the author can do about a disk that does not take a change. Undefined for a failure of another kind. */
export function describeRefusedWrite(error: unknown, notAllowed: string): string | undefined {
  const code = errorCode(error);
  if (code === "EACCES" || code === "EPERM") return notAllowed;
  if (code === "EROFS") return "the disk is read-only.";
  if (code === "ENOSPC" || code === "EDQUOT") return "the disk is full. Free some space.";
  return undefined;
}

export function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}
