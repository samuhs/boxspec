/** Latin accents are dropped; letters and digits of any alphabet are kept. */
export function fileName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Whether two system names give the same export file on some disk. Upper case
 * joins what lower case keeps apart: macOS takes "straße" and "strasse" as one.
 */
export function isSameFile(name: unknown, other: unknown): boolean {
  if (typeof name !== "string" || typeof other !== "string") return false;
  const file = fileName(name).toUpperCase();
  return file !== "" && file === fileName(other).toUpperCase();
}
