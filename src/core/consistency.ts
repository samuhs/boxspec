import { isSameFile } from "./file-name.js";
import { formatPath, valueAt, type Finding, type Path } from "./path.js";
import { isSameRequirement } from "./requirement-name.js";

/**
 * The rules that compare one part of the diagram with another. They read the
 * raw value, so their problems are reported together with the format ones.
 */
export function checkConsistency(root: unknown): Finding[] {
  const elements = pathsIn(root, ["elements"]).flatMap((path) => [path, ...pathsIn(root, [...path, "items"])]);
  const relations = pathsIn(root, ["relations"]);
  return [
    ...checkIds(root, [...elements, ...relations]),
    ...checkFileNames(root),
    ...checkExistingSystems(root),
    ...checkOwners(root),
    ...checkRequirements(root, elements),
    ...checkRelationEnds(root, elements, relations),
  ];
}

function checkFileNames(root: unknown): Finding[] {
  const names = pathsIn(root, ["elements"])
    .filter((path) => valueAt(root, [...path, "type"]) === "system" && !isExisting(root, path))
    .map((path) => ({ path: [...path, "name"], name: valueAt(root, [...path, "name"]) }));
  return names.flatMap(({ path, name }, index) => {
    const same = names.slice(0, index).find((other) => isSameFile(other.name, name));
    if (!same) return [];
    const message = `This gives the same export file as ${formatPath(same.path)}. Rename one of them.`;
    return [{ path, message }];
  });
}

/** An existing system gets no file, so work inside it would be left out of the export without notice. */
function checkExistingSystems(root: unknown): Finding[] {
  return pathsIn(root, ["elements"])
    .filter((path) => isExisting(root, path))
    .flatMap((system) => {
      const fix = `Set ${formatPath([...system, "status"])} to change, or this one to existing.`;
      const message = `An existing system gets no file, so nobody would see this work. ${fix}`;
      return pathsIn(root, [...system, "items"])
        .map((item) => [...item, "status"])
        .filter((path) => ["build", "change"].includes(valueAt(root, path) as string))
        .map((path) => ({ path, message }));
    });
}

/** An existing owner gets no file, so work on its shared resources would be left out as well. */
function checkOwners(root: unknown): Finding[] {
  const elements = pathsIn(root, ["elements"]);
  const typeOf = (path: Path) => valueAt(root, [...path, "type"]);
  const systems = elements.filter((path) => typeOf(path) === "system");
  return elements
    .filter((path) => ["database", "queue"].includes(typeOf(path) as string))
    .flatMap((resource) => {
      const path = [...resource, "owner"];
      const id = valueAt(root, path);
      if (typeof id !== "string" || id.trim() === "") return [];
      const owner = systems.find((system) => valueAt(root, [...system, "id"]) === id);
      if (!owner) {
        const message = `No system has the id ${JSON.stringify(id)}. Correct the id, or add the system.`;
        return [{ path, message }];
      }
      const status = [...resource, "status"];
      // Without a status, a shared resource is to build.
      if (!isExisting(root, owner) || !["build", "change", undefined].includes(valueAt(root, status) as string)) return [];
      const fix = `Set ${formatPath([...owner, "status"])} to change, or this one to existing.`;
      const message = `The owner is an existing system, which gets no file, so nobody would see this work. ${fix}`;
      return [{ path: status, message }];
    });
}

function isExisting(root: unknown, element: Path): boolean {
  return valueAt(root, [...element, "status"]) === "existing";
}

function checkIds(root: unknown, owners: Path[]): Finding[] {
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

/** Two values for the same requirement would contradict each other in the export. */
function checkRequirements(root: unknown, owners: Path[]): Finding[] {
  return owners.flatMap((owner) => {
    const requirements = pathsIn(root, [...owner, "requirements"]);
    const nameOf = (path: Path) => valueAt(root, [...path, "name"]);
    return requirements.flatMap((path, index) => {
      const same = requirements.slice(0, index).find((other) => isSameRequirement(nameOf(other), nameOf(path)));
      if (!same) return [];
      const message = `This is the same requirement as ${formatPath(same)}. Keep only one of them.`;
      return [{ path: [...path, "name"], message }];
    });
  });
}

function checkRelationEnds(root: unknown, elements: Path[], relations: Path[]): Finding[] {
  const ids = new Set(elements.map((path) => valueAt(root, [...path, "id"])));
  return relations
    .flatMap((path) => [[...path, "from"], [...path, "to"]])
    .flatMap((path) => {
      const id = valueAt(root, path);
      if (typeof id !== "string" || id.trim() === "" || ids.has(id)) return [];
      const message = `No element has the id ${JSON.stringify(id)}. Correct the id, or add the element.`;
      return [{ path, message }];
    });
}

/** The path of each entry of a list; none when the value is not a list. */
function pathsIn(root: unknown, path: Path): Path[] {
  const list = valueAt(root, path);
  return Array.isArray(list) ? list.map((_, index) => [...path, index]) : [];
}
