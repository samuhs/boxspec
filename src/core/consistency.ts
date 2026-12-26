import { isNotApplicable } from "./diagram.js";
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
  const shapes = pathsIn(root, ["shapes"]);
  const flows = pathsIn(root, ["flows"]);
  const projects = pathsIn(root, ["projects"]);
  return [
    ...checkIds(root, [...projects, ...elements, ...relations, ...shapes, ...flows]),
    ...checkFileNames(root),
    ...checkExistingSystems(root),
    ...checkOwners(root),
    ...checkTableOwners(root),
    ...checkExistingOwners(root),
    ...checkRequirements(root, elements),
    ...checkProjects(root, projects, [...pathsIn(root, ["elements"]), ...shapes]),
    ...checkRelationEnds(root, elements, relations, shapes),
    ...checkFlowEnds(root, elements, flows, shapes),
    ...checkRelationEndpoints(root, elements, relations),
    ...checkScenarios(root, elements, relations),
    ...checkInferenceFields(root, elements, relations),
    ...checkDiagramKind(root),
    ...checkBranchArrows(root, relations),
  ];
}

const VERDICTS = ["confirma", "refuta", "inconclusivo"] as const;

/** Branch arrows leave only the decision criterion or the result, and each verdict at most once. */
function checkBranchArrows(root: unknown, relations: Path[]): Finding[] {
  const kind = valueAt(root, ["diagramKind"]) ?? "architecture";
  const typeOf = (id: unknown) => {
    const path = pathsIn(root, ["elements"]).find((element) => valueAt(root, [...element, "id"]) === id);
    return path ? valueAt(root, [...path, "type"]) : undefined;
  };
  const findings: Finding[] = [];
  const seen = new Map<string, Path>();
  for (const relation of relations) {
    const verdict = valueAt(root, [...relation, "verdict"]);
    const condition = valueAt(root, [...relation, "condition"]);
    if (verdict === undefined && condition === undefined) continue;
    if (kind !== "experiment") {
      findings.push({
        path: [...relation, verdict === undefined ? "condition" : "verdict"],
        message: 'A branch arrow belongs only to an experiment drawing. Remove "verdict" and "condition", or set "diagramKind" to "experiment".',
      });
      continue;
    }
    const from = valueAt(root, [...relation, "from"]);
    const fromType = typeOf(from);
    if (fromType !== "decisionCriterion" && fromType !== "result") {
      findings.push({
        path: [...relation, "from"],
        message: "A branch arrow leaves only the decision criterion or the result. Change \"from\", or remove the verdict.",
      });
    }
    if (typeof verdict !== "string" || !(VERDICTS as readonly string[]).includes(verdict)) continue;
    const key = `${String(from)}:${verdict}`;
    const first = seen.get(key);
    if (first) {
      findings.push({
        path: [...relation, "verdict"],
        message: `This box already has a branch with verdict ${JSON.stringify(verdict)}. Keep only one arrow per verdict.`,
      });
    } else {
      seen.set(key, relation);
    }
  }
  return findings;
}

const ARCHITECTURE_TYPES = ["system", "database", "queue", "dataset", "modelRegistry", "vectorStore", "table"] as const;
const EXPERIMENT_TYPES = [
  "hypothesis",
  "premises",
  "data",
  "baseline",
  "variant",
  "metric",
  "protocol",
  "decisionCriterion",
  "result",
] as const;
const SINGLETON_EXPERIMENT_TYPES = EXPERIMENT_TYPES.filter((type) => type !== "variant");

/** Experiment boxes belong only to an experiment drawing, and architecture boxes only to an architecture one. */
function checkDiagramKind(root: unknown): Finding[] {
  const kind = valueAt(root, ["diagramKind"]) ?? "architecture";
  if (kind !== "architecture" && kind !== "experiment") return [];
  const elements = pathsIn(root, ["elements"]);
  const mixed = elements.flatMap((path) => {
    const type = valueAt(root, [...path, "type"]);
    if (typeof type !== "string") return [];
    if (kind === "architecture" && (EXPERIMENT_TYPES as readonly string[]).includes(type)) {
      return [
        {
          path: [...path, "type"],
          message:
            'This is an experiment box, and this drawing is architecture. Set "diagramKind" to "experiment", or remove the box.',
        },
      ];
    }
    if (kind === "experiment" && (ARCHITECTURE_TYPES as readonly string[]).includes(type)) {
      return [
        {
          path: [...path, "type"],
          message:
            'This is an architecture box, and this drawing is an experiment. Remove it, or set "diagramKind" to "architecture".',
        },
      ];
    }
    return [];
  });
  if (kind !== "experiment") return mixed;
  const duplicates = SINGLETON_EXPERIMENT_TYPES.flatMap((type) => {
    const found = elements.filter((path) => valueAt(root, [...path, "type"]) === type);
    return found.slice(1).map((path) => ({
      path: [...path, "type"],
      message: `This drawing already has a ${type}. An experiment has only one of each box, except variants.`,
    }));
  });
  return [...mixed, ...duplicates];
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

function checkProjects(root: unknown, projects: Path[], members: Path[]): Finding[] {
  const known = idsAt(root, projects);
  return members.flatMap((member) => {
    const path = [...member, "project"];
    const id = valueAt(root, path);
    if (typeof id !== "string" || id.trim() === "" || known.has(id)) return [];
    const message = `No project has the id ${JSON.stringify(id)}. Correct the id, or add the project to "projects".`;
    return [{ path, message }];
  });
}

function checkOwners(root: unknown): Finding[] {
  return ownedResources(root).flatMap(({ resource, id, owner }) => {
    if (owner) return [];
    const message = `No system has the id ${JSON.stringify(id)}. Correct the id, or add the system.`;
    return [{ path: [...resource, "owner"], message }];
  });
}

/** An existing owner gets no file, so work on its shared resources would be left out as well. */
function checkExistingOwners(root: unknown): Finding[] {
  const ofShared = ownedResources(root).flatMap(({ resource, owner }) => {
    const path = [...resource, "status"];
    // Without a status, a shared resource is to build.
    const isWork = [undefined, "build", "change"].some((status) => status === valueAt(root, path));
    if (!owner || !isExisting(root, owner) || !isWork) return [];
    const fix = `Set ${formatPath([...owner, "status"])} to change, or this one to existing.`;
    const message = `The owner is an existing system, which gets no file, so nobody would see this work. ${fix}`;
    return [{ path, message }];
  });
  return [...ofShared, ...checkExistingTableOwners(root)];
}

/** Work on a table whose owner sits in an existing system would be left out of the export. */
function checkExistingTableOwners(root: unknown): Finding[] {
  const elements = pathsIn(root, ["elements"]);
  const systems = elements.filter((path) => valueAt(root, [...path, "type"]) === "system");
  return elements
    .filter((path) => valueAt(root, [...path, "type"]) === "table")
    .flatMap((table) => {
      const path = [...table, "status"];
      const isWork = [undefined, "build", "change"].some((status) => status === valueAt(root, path));
      const ownerId = valueAt(root, [...table, "owner"]);
      if (!isWork || typeof ownerId !== "string" || ownerId.trim() === "") return [];
      const ownerSystem = systemOfOwner(root, ownerId, systems, elements);
      if (!ownerSystem || !isExisting(root, ownerSystem)) return [];
      const fix = `Set ${formatPath([...ownerSystem, "status"])} to change, or this one to existing.`;
      const message = `The owner is an existing system, which gets no file, so nobody would see this work. ${fix}`;
      return [{ path, message }];
    });
}

function systemOfOwner(root: unknown, ownerId: string, systems: Path[], elements: Path[]): Path | undefined {
  const asSystem = systems.find((system) => valueAt(root, [...system, "id"]) === ownerId);
  if (asSystem) return asSystem;
  for (const system of systems) {
    if (pathsIn(root, [...system, "items"]).some((item) => valueAt(root, [...item, "id"]) === ownerId)) return system;
  }
  const resource = elements.find((path) => valueAt(root, [...path, "id"]) === ownerId);
  const owner = resource ? valueAt(root, [...resource, "owner"]) : undefined;
  return typeof owner === "string" ? systems.find((system) => valueAt(root, [...system, "id"]) === owner) : undefined;
}

/** The shared resources that name an owner, with the system it is, if there is one. */
function ownedResources(root: unknown): { resource: Path; id: string; owner: Path | undefined }[] {
  const elements = pathsIn(root, ["elements"]);
  const typeOf = (path: Path) => valueAt(root, [...path, "type"]);
  const systems = elements.filter((path) => typeOf(path) === "system");
  return elements
    .filter((path) =>
      ["database", "queue", "dataset", "modelRegistry", "vectorStore"].includes(typeOf(path) as string),
    )
    .flatMap((resource) => {
      const id = valueAt(root, [...resource, "owner"]);
      if (typeof id !== "string" || id.trim() === "") return [];
      return [{ resource, id, owner: systems.find((system) => valueAt(root, [...system, "id"]) === id) }];
    });
}

/** Boxes a table may name as owner: a data store, a dataset, another table, a datastore component, or a system. */
const TABLE_OWNER_TYPES = ["database", "queue", "dataset", "modelRegistry", "vectorStore", "table", "component", "system"] as const;

/** A table owner is optional. When it is set, it must be an existing data box, and not the table itself. */
function checkTableOwners(root: unknown): Finding[] {
  const elements = pathsIn(root, ["elements"]);
  const places = [
    ...elements.map((path) => ({ path, type: valueAt(root, [...path, "type"]), id: valueAt(root, [...path, "id"]) })),
    ...elements.flatMap((path) =>
      pathsIn(root, [...path, "items"]).map((item) => ({
        path: item,
        type: valueAt(root, [...item, "type"]),
        id: valueAt(root, [...item, "id"]),
      })),
    ),
  ];
  return elements
    .filter((path) => valueAt(root, [...path, "type"]) === "table")
    .flatMap((table) => {
      const id = valueAt(root, [...table, "owner"]);
      if (typeof id !== "string" || id.trim() === "") return [];
      if (id === valueAt(root, [...table, "id"])) {
        return [{ path: [...table, "owner"], message: "A table cannot be its own owner. Point to another data box, or leave owner out." }];
      }
      const found = places.find((place) => place.id === id);
      if (!found) {
        return [
          {
            path: [...table, "owner"],
            message: `No data box has the id ${JSON.stringify(id)}. Correct the id, add the data box, or leave owner out.`,
          },
        ];
      }
      if (!(TABLE_OWNER_TYPES as readonly string[]).includes(found.type as string)) {
        return [
          {
            path: [...table, "owner"],
            message: `The owner of a table must be a data box, such as a database, a dataset or a warehouse. ${JSON.stringify(id)} is a ${String(found.type)}.`,
          },
        ];
      }
      return [];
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

function checkRelationEnds(root: unknown, elements: Path[], relations: Path[], shapes: Path[]): Finding[] {
  const shapeIds = idsAt(root, shapes);
  const projectIds = idsAt(root, pathsIn(root, ["projects"]));
  const messageFor = (id: string) => {
    if (projectIds.has(id)) return endsAtProject(id);
    if (!shapeIds.has(id)) return `No element has the id ${JSON.stringify(id)}. Correct the id, or add the element.`;
    return `${JSON.stringify(id)} is a shape, and a relation links only elements. Move this to "flows", or change the id.`;
  };
  return unknownEnds(root, relations, idsAt(root, elements)).map(({ path, id }) => ({
    path,
    message: messageFor(id),
  }));
}

/** Between two elements, a flow would hide from the export how they communicate. */
function checkFlowEnds(root: unknown, elements: Path[], flows: Path[], shapes: Path[]): Finding[] {
  const elementIds = idsAt(root, elements);
  const shapeIds = idsAt(root, shapes);
  const projectIds = idsAt(root, pathsIn(root, ["projects"]));
  const unknown = unknownEnds(root, flows, new Set([...elementIds, ...shapeIds])).map(({ path, id }) => ({
    path,
    message: projectIds.has(id)
      ? endsAtProject(id)
      : `No element or shape has the id ${JSON.stringify(id)}. Correct the id, or add what it should be.`,
  }));
  const isElement = (path: Path) => elementIds.has(valueAt(root, path)) && !shapeIds.has(valueAt(root, path));
  const withoutShape = flows
    .filter((path) => isElement([...path, "from"]) && isElement([...path, "to"]))
    .map((path) => ({
      path,
      message: 'No end of this flow is a shape. Move it to "relations", or point one of its ends to a shape.',
    }));
  return [...unknown, ...withoutShape];
}

function endsAtProject(id: string): string {
  return `${JSON.stringify(id)} is a project, and an arrow links only what is in it. Use the id of one of its parts.`;
}

function idsAt(root: unknown, owners: Path[]): Set<unknown> {
  return new Set(owners.map((path) => valueAt(root, [...path, "id"])));
}

/** The ends of relations or flows that have an id, and one that is not in `known`. */
function unknownEnds(root: unknown, links: Path[], known: Set<unknown>): { path: Path; id: string }[] {
  return links
    .flatMap((path) => [[...path, "from"], [...path, "to"]])
    .flatMap((path) => {
      const id = valueAt(root, path);
      return typeof id !== "string" || id.trim() === "" || known.has(id) ? [] : [{ path, id }];
    });
}

/** Without this, the export would say that no endpoint applies next to the data of one. */
function checkRelationEndpoints(root: unknown, elements: Path[], relations: Path[]): Finding[] {
  const endpoints = elements.filter((path) => valueAt(root, [...path, "type"]) === "endpoint");
  const ids = new Set(endpoints.map((path) => valueAt(root, [...path, "id"])));
  return relations
    .filter((path) => isNotApplicable(valueAt(root, [...path, "endpoint"])) && ids.has(valueAt(root, [...path, "to"])))
    .map((path) => ({
      path: [...path, "endpoint"],
      message: 'The relation points to an endpoint, so this contradicts it. Remove this, or change "to".',
    }));
}

const INFERENCE_FIELDS = ["serving", "sla", "fallback"] as const;

/** Serving, SLA and fallback belong only to an endpoint that has a relation to a model, in either direction. */
function checkInferenceFields(root: unknown, elements: Path[], relations: Path[]): Finding[] {
  const models = new Set(
    elements.filter((path) => valueAt(root, [...path, "type"]) === "model").map((path) => valueAt(root, [...path, "id"])),
  );
  const linked = new Set<unknown>();
  for (const relation of relations) {
    const from = valueAt(root, [...relation, "from"]);
    const to = valueAt(root, [...relation, "to"]);
    if (models.has(from)) linked.add(to);
    if (models.has(to)) linked.add(from);
  }
  return elements
    .filter((path) => valueAt(root, [...path, "type"]) === "endpoint")
    .flatMap((endpoint) => {
      if (linked.has(valueAt(root, [...endpoint, "id"]))) return [];
      return INFERENCE_FIELDS.flatMap((field) => {
        if (valueAt(root, [...endpoint, field]) === undefined) return [];
        return [
          {
            path: [...endpoint, field],
            message:
              "This field is only for an endpoint that has a relation to a model. Add that relation, or remove serving, sla and fallback.",
          },
        ];
      });
    });
}

/** Scenarios go only to the integration text, which leaves out what happens inside one system. */
function checkScenarios(root: unknown, elements: Path[], relations: Path[]): Finding[] {
  // The index of what has the id: a system for itself and its items, or a shared resource.
  const placesOf = (id: unknown) =>
    elements.filter((path) => valueAt(root, [...path, "id"]) === id).map(([, index]) => index);
  return relations
    .filter((path) => pathsIn(root, [...path, "scenarios"]).length > 0)
    .filter((path) => {
      const [from, to] = [placesOf(valueAt(root, [...path, "from"])), placesOf(valueAt(root, [...path, "to"]))];
      // An unknown or repeated id is a problem of its own, and does not tell where the relation goes.
      return from.length === 1 && to.length === 1 && from[0] === to[0];
    })
    .map((path) => ({
      path: [...path, "scenarios"],
      message:
        "No file would show this, because the relation stays inside one system. Remove it, or link two systems.",
    }));
}

/** The path of each entry of a list; none when the value is not a list. */
function pathsIn(root: unknown, path: Path): Path[] {
  const list = valueAt(root, path);
  return Array.isArray(list) ? list.map((_, index) => [...path, index]) : [];
}
