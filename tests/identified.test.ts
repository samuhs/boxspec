import { expect, test } from "vitest";
import { partOf } from "../src/canvas/fields.js";
import {
  applyOperations,
  endAt,
  everythingIn,
  findById,
  interpretQuickText,
  nameOf,
  resolveRelation,
  typeOf,
  type CreatedTarget,
  type Diagram,
} from "../src/core/index.js";

// What an id is, at the interface of the module that says it, and in the three places that ask it: the edit, the
// quick text and the panel. All without a browser.

const diagram: Diagram = {
  formatVersion: 1,
  name: "Test",
  projects: [{ id: "loja", name: "Loja" }],
  elements: [
    {
      id: "shop",
      type: "system",
      name: "shop",
      items: [
        { id: "create", type: "endpoint", name: "POST /orders" },
        { id: "rules", type: "component", name: "rules" },
        { id: "search", type: "tool", name: "search" },
        { id: "own-db", type: "database", name: "orders" },
        { id: "own-queue", type: "queue", name: "jobs" },
      ],
    },
    { id: "db", type: "database", name: "orders" },
    { id: "queue", type: "queue", name: "events" },
  ],
  relations: [
    { id: "reads", from: "create", to: "db" },
    { id: "saves", from: "create", to: "own-db" },
  ],
  shapes: [{ id: "check", shape: "diamond", text: "tem  estoque?\nse não, avisa" }],
  flows: [{ id: "starts", from: "create", to: "check" }],
};

/** A kind that is missing here does not compile. */
const every = { element: true, relation: true, shape: true, flow: true, project: true } satisfies Record<CreatedTarget["kind"], true>;
const kinds = Object.keys(every) as CreatedTarget["kind"][];

/** Everything above: its id, its kind, its type, its name and the system that holds it. */
const all = [
  ["loja", "project", "project", "Loja", undefined],
  ["shop", "element", "system", "shop", undefined],
  ["create", "element", "endpoint", "POST /orders", "shop"],
  ["rules", "element", "component", "rules", "shop"],
  ["search", "element", "tool", "search", "shop"],
  ["own-db", "element", "database", "orders", "shop"],
  ["own-queue", "element", "queue", "jobs", "shop"],
  ["db", "element", "database", "orders", undefined],
  ["queue", "element", "queue", "events", undefined],
  ["reads", "relation", "relation", "shop POST /orders -> orders", undefined],
  ["saves", "relation", "relation", "shop POST /orders -> shop orders", undefined],
  ["check", "shape", "shape", "tem estoque?…", undefined],
  ["starts", "flow", "flow", "shop POST /orders -> tem estoque?…", undefined],
] as const;

test.each(all)("%s is a thing of the diagram: %s, %s, %s", (id, kind, type, name, system) => {
  const found = findById(diagram, id)!;
  expect([found.kind, typeOf(found), nameOf(diagram, found), found.system?.id]).toEqual([kind, type, name, system]);
  expect(found.details.id).toBe(id);
});

test("everything with an id is there once, and nothing else is", () => {
  expect(new Set(all.map(([, kind]) => kind))).toEqual(new Set(kinds));
  expect(everythingIn(diagram).map(({ details }) => details.id).sort()).toEqual(all.map(([id]) => id).sort());
  for (const id of ["gone", "", "__proto__", "orders", "Loja"]) expect(findById(diagram, id)).toBeUndefined();
  expect(everythingIn({ formatVersion: 1, name: "Empty", elements: [] })).toEqual([]);
});

const source = JSON.stringify(diagram);
const removing = (target: CreatedTarget) => applyOperations(source, [{ op: "remove", target }]);
const typing = (target: CreatedTarget) => interpretQuickText(source, target, "->");

test.each(all)("%s is only a %s, for whoever says what it is", (id, own) => {
  for (const kind of kinds) {
    const target = { kind, id };
    const gone = { ok: false, messages: [`No ${kind} has the id "${id}". It may have been removed.`] };
    const lost = { ok: false, message: "What this line is about is no longer in the diagram.", suggestions: [] };
    if (kind === own) {
      expect(removing(target).ok).toBe(true);
      expect(typing(target)).not.toEqual(lost);
    } else {
      expect(removing(target)).toEqual(gone);
      expect(typing(target)).toEqual(lost);
    }
  }
});

/** What each place calls it: a removal, a line with nothing in it and the panel. */
test.each([
  ["loja", "project Loja", "Loja", "project Loja"],
  ["create", "endpoint POST /orders, 2 relations and 1 flow", "POST /orders", "endpoint POST /orders"],
  ["db", "database orders and 1 relation", "orders", "database orders"],
  ["own-db", "database orders and 1 relation", "orders", "database orders"],
  ["reads", "relation POST /orders -> orders", "shop POST /orders -> orders", "relation shop POST /orders -> orders"],
  ["saves", "relation POST /orders -> orders", "shop POST /orders -> shop orders", "relation shop POST /orders -> shop orders"],
  ["check", "shape tem estoque?… and 1 flow", "tem estoque?…", "shape tem estoque?…"],
  ["starts", "flow POST /orders -> tem estoque?…", "shop POST /orders -> tem estoque?…", "flow shop POST /orders -> tem estoque?…"],
])("%s has the same name as always in each place", (id, removed, typed, shown) => {
  const { kind, details, system } = findById(diagram, id)!;
  const target = { kind, id };
  expect(removing(target)).toMatchObject({ summary: `Removed ${removed}.` });
  expect(interpretQuickText(source, target, "")).toMatchObject({ message: `Type what to do to ${typed}.` });
  expect(partOf(diagram, target)).toMatchObject({ target, title: shown, values: details });
  expect(partOf(diagram, target)!.system).toBe(system);
});

test("a shared resource is told from the same thing inside a system", () => {
  const refused = (id: string) => interpretQuickText(source, { kind: "element", id }, "async");
  expect(refused("db")).toMatchObject({ message: '"async" is for a relation, and orders is a shared database.' });
  expect(refused("own-db")).toMatchObject({ message: '"async" is for a relation, and orders is a database.' });
});

test("an arrow ends at an element, with its system, or at a shape", () => {
  const [shop, db] = diagram.elements;
  expect(endAt(diagram, "create")).toEqual({ element: shop, item: findById(diagram, "create")!.details });
  expect(endAt(diagram, "db")).toEqual({ element: db });
  expect(endAt(diagram, "check")).toBe(diagram.shapes![0]);
  for (const id of ["loja", "reads", "starts", "gone"]) expect(endAt(diagram, id)).toBeUndefined();
  expect(resolveRelation(diagram, "reads")).toEqual({
    details: diagram.relations![0],
    from: endAt(diagram, "create"),
    to: endAt(diagram, "db"),
  });
  for (const id of ["starts", "db", "gone"]) expect(resolveRelation(diagram, id)).toBeUndefined();
});
