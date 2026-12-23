import { isSameFile } from "./file-name.js";
import { formatPath, valueAt, type Path } from "./path.js";

interface Found {
  path: Path;
  message: string;
}

/**
 * The rules that compare one part of the diagram with another. They read the
 * raw value, so their problems are reported together with the format ones.
 */
export function checkReferences(root: unknown): Found[] {
  const elements = pathsIn(root, ["elements"]).flatMap((path) => [path, ...pathsIn(root, [...path, "items"])]);
  const relations = pathsIn(root, ["relations"]);
  return [
    ...checkIds(root, [...elements, ...relations]),
    ...checkFileNames(root),
    ...checkRelationEnds(root, elements, relations),
  ];
}

function checkFileNames(root: unknown): Found[] {
  const names = pathsIn(root, ["elements"])
    .filter((path) => valueAt(root, [...path, "type"]) === "system")
    .map((path) => ({ path: [...path, "name"], name: valueAt(root, [...path, "name"]) }));
  return names.flatMap(({ path, name }, index) => {
    const same = names.slice(0, index).find((other) => isSameFile(other.name, name));
    if (!same) return [];
    const message = `This gives the same export file as ${formatPath(same.path)}. Rename one of them.`;
    return [{ path, message }];
  });
}

function checkIds(root: unknown, owners: Path[]): Found[] {
  const first = new Map<string, Path>();
  return owners.flatMap((owner) => {
    const path = [...owner, "id"];
    const id = valueAt(root, path);
    if (typeof id !== "string" || id.trim() === "") return [];
    const used = first.get(id);
    if (!used) {
      first.set(id, owner);
      return [];
    }
    const message = `The id ${JSON.stringify(id)} is already used by ${formatPath(used)}. Change it to a unique id.`;
    return [{ path, message }];
  });
}

function checkRelationEnds(root: unknown, elements: Path[], relations: Path[]): Found[] {
  const ids = new Set(elements.map((path) => valueAt(root, [...path, "id"])));
  return relations
    .flatMap((path) => [[...path, "from"], [...path, "to"]])
    .flatMap((path) => {
      const id = valueAt(root, path);
      if (typeof id !== "string" || id.trim() === "" || ids.has(id)) return [];
      const message = `No system or item has the id ${JSON.stringify(id)}. Correct the id, or add the element.`;
      return [{ path, message }];
    });
}

/** The path of each entry of a list; none when the value is not a list. */
function pathsIn(root: unknown, path: Path): Path[] {
  const list = valueAt(root, path);
  return Array.isArray(list) ? list.map((_, index) => [...path, index]) : [];
}
