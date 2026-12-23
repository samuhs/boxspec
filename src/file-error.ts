export function describeFileError(error: unknown): string {
  const code = errorCode(error);
  if (code === "ENOENT") return "the file does not exist. Check the path.";
  if (code === "EISDIR") return "it is a folder. Pass the path of a file.";
  return error instanceof Error ? error.message : String(error);
}

export function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}
