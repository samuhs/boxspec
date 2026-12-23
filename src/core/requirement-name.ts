/** Whether two names mean the same requirement. "P95" and "p95" do. */
export function isSameRequirement(name: unknown, other: unknown): boolean {
  if (typeof name !== "string" || typeof other !== "string") return false;
  const requirement = normalize(name);
  return requirement !== "" && requirement === normalize(other);
}

function normalize(name: string): string {
  return name.normalize("NFC").trim().toLowerCase();
}
