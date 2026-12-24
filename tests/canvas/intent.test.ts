import { expect, test } from "vitest";
import { outcomeOf, stepOf, type Intent } from "../../src/canvas/intent.js";
import { applyOperations, type Diagram, type Operation } from "../../src/core/index.js";

// The rules about places and frames, at the interface of their module. What the author sees and does with the mouse
// is tested in a browser, in the other files of this folder.

/** Every system here is 250 wide and 66 high, so its middle is at 125, 33. */
const system = (id: string, project?: string) => ({ id, type: "system" as const, name: id, ...(project && { project }) });
const project = (id: string) => ({ id, name: id });
const text = (fields: object) => JSON.stringify({ formatVersion: 1, name: "Test", elements: [], ...fields });

function after(fields: object, intent: Intent): Diagram {
  const source = text(fields);
  const done = applyOperations(source, stepOf(source, intent));
  if (!done.ok) throw new Error(done.messages.join(" "));
  return JSON.parse(done.source);
}

/** The project of each box that is in one. */
const membersOf = ({ elements }: Diagram) =>
  Object.fromEntries(elements.flatMap(({ id, project }) => (project === undefined ? [] : [[id, project]])));

/** Where everything is drawn, whether the file says it or not. */
function drawnIn(diagram: Diagram) {
  const { elements, shapes, frames } = outcomeOf(diagram).places;
  return Object.fromEntries([...elements, ...shapes, ...frames].map(([id, { x, y }]) => [id, { x, y }]));
}

/** Two frames, one over the other from 300 to 400. The first one is the smaller. */
const over = {
  projects: [project("small"), project("big")],
  layout: { small: { x: 0, y: 0, width: 400, height: 300 }, big: { x: 300, y: 0, width: 600, height: 300 } },
};
/** Inside the frame that it is in, so that it does not grow. */
const START: Record<string, object> = { none: { x: 0, y: 900 }, small: { x: 50, y: 100 }, big: { x: 500, y: 100 } };

test.each([
  ["with its middle in one frame", undefined, { x: 0, y: 100 }, "small"],
  ["with its middle just out of the frame", undefined, { x: 0, y: 270 }, undefined],
  ["over two frames, in none of them", undefined, { x: 225, y: 100 }, "small"],
  ["over two frames, in the bigger one", "big", { x: 225, y: 100 }, "big"],
  ["over a frame, from the other one", "big", { x: 0, y: 100 }, "small"],
  ["out of all frames", "small", { x: 0, y: 900 }, undefined],
])("a box left %s", (_, from, position, to) => {
  const layout = { ...over.layout, box: START[from ?? "none"] };
  const diagram = { ...over, elements: [system("box", from)], layout };
  const move = { id: "box", position };
  const { projects, joined } = outcomeOf(JSON.parse(text(diagram)), move);
  expect([projects.get("box"), joined]).toEqual([to, to === from ? undefined : to]);
  expect(membersOf(after(diagram, { act: "move", ...move }))).toEqual(to ? { box: to } : {});
});

test("a frame that gets another size takes free boxes, leaves out its own, and takes none of another project", () => {
  const diagram = {
    projects: [project("one"), project("two")],
    elements: [system("free"), system("own", "one"), system("other", "two")],
    layout: {
      one: { x: 0, y: 1000, width: 300, height: 200 },
      two: { x: 0, y: 0, width: 300, height: 200 },
      free: { x: 400, y: 0 },
      own: { x: 0, y: 1060 },
      other: { x: 24, y: 60 },
    },
  };
  const move = { id: "one", position: { x: 0, y: 0 }, size: { width: 700, height: 200 } };
  const { projects, joined } = outcomeOf(JSON.parse(text(diagram)), move);
  expect([Object.fromEntries(projects), joined]).toEqual([{ free: "one", own: undefined, other: "two" }, undefined]);
  expect(membersOf(after(diagram, { act: "move", ...move }))).toEqual({ free: "one", other: "two" });
});

/** The middle of "wide" is in a frame that ends at 500. Around "wide", it ends at 614, and covers "far" too. */
const growing = { elements: [system("wide"), system("far")], wide: { x: 340, y: 60 }, far: { x: 480, y: 160 } };

test("a frame takes what it covers once it has grown, with another size and when it is new", () => {
  const { elements, wide, far } = growing;
  const loja = { x: 0, y: 0, width: 300, height: 400 };
  const resized = after(
    { projects: [project("loja")], elements, layout: { loja, wide, far } },
    { act: "move", id: "loja", position: { x: 0, y: 0 }, size: { width: 500, height: 400 } },
  );
  expect(membersOf(resized)).toEqual({ wide: "loja", far: "loja" });

  // A new frame is 520 by 320, here from -20, 0 to 500, 320.
  const dropped = after({ elements, layout: { wide, far } }, { act: "drop", adding: { op: "addProject", name: "Loja" }, middle: { x: 240, y: 160 } });
  expect(membersOf(dropped)).toEqual({ wide: "loja", far: "loja" });
  expect(dropped.layout).toEqual({ wide, far, loja: { x: -20, y: 0, width: 520, height: 320 } });
});

test("a frame that moves takes only its own along, and keeps the size that the author gave it", () => {
  // It is drawn bigger than that, from -24, around "low".
  const diagram = {
    projects: [project("loja")],
    elements: [system("low", "loja"), system("free")],
    layout: { loja: { x: 0, y: 0, width: 300, height: 200 }, low: { x: 0, y: 600 }, free: { x: 20, y: 60 } },
  };
  const { layout, ...rest } = after(diagram, { act: "move", id: "loja", position: { x: 76, y: 10 } });
  expect(layout).toEqual({ loja: { x: 100, y: 10, width: 300, height: 200 }, low: { x: 100, y: 610 }, free: { x: 20, y: 60 } });
  expect(membersOf(rest)).toEqual({ low: "loja" });
});

const loja = project("loja");
const inProject = (id: string, value: string): Operation[] => [{ op: "set", target: { kind: "element", id }, field: "project", value }];

test("a box that is put in a project by its field goes to the frame, unless it is over it already", () => {
  const diagram = { projects: [loja], elements: [system("a")] };
  const frame = { x: 1000, y: 1000, width: 500, height: 400 };
  expect(after({ ...diagram, layout: { loja: frame, a: { x: 0, y: 0 } } }, inProject("a", "loja")).layout).toEqual({
    loja: frame,
    a: { x: 1024, y: 1052 },
  });
  const layout = { loja: frame, a: { x: 1200, y: 1200 } };
  expect(after({ ...diagram, layout }, inProject("a", "loja")).layout).toEqual(layout);
});

test("a new project for a box goes around it, takes the free boxes there, and is never over another frame", () => {
  const wrapping = (id: string): Intent => [{ op: "addProject", name: "Nova" }, ...inProject(id, "nova")];
  const layout = { a: { x: 0, y: 0 }, b: { x: 60, y: 20 }, c: { x: 0, y: 500 } };
  const alone = after({ elements: [system("a"), system("b"), system("c")], layout }, wrapping("a"));
  expect(membersOf(alone)).toEqual({ a: "nova", b: "nova" });
  expect(alone.layout!.nova).toEqual({ x: -24, y: -52, width: 298, height: 152 });

  const frame = { x: 0, y: 0, width: 500, height: 400 };
  const diagram = { projects: [loja], elements: [system("a", "loja")], layout: { loja: frame, a: { x: 100, y: 100 } } };
  const apart = after(diagram, wrapping("a"));
  const { nova } = apart.layout as Record<string, { x: number }>;
  expect(nova!.x).toBeGreaterThan(frame.x + frame.width);
  expect(apart.layout!.loja).toEqual(frame);
});

test.each<[string, Intent]>([
  ["is removed", [{ op: "remove", target: { kind: "element", id: "a" } }]],
  ["is taken out of it", [{ op: "clear", target: { kind: "element", id: "a" }, field: "project" }]],
  ["goes to another project", inProject("a", "far")],
])("a frame stays where it was around its only box, when that %s", (_, intent) => {
  const far = { x: 2000, y: 0, width: 520, height: 320 };
  const diagram = { projects: [loja, project("far")], elements: [system("a", "loja")], layout: { a: { x: 50, y: 80 }, far } };
  expect(after(diagram, intent).layout!.loja).toEqual({ x: 26, y: 28, width: 298, height: 152 });
});

test("a shape joins and leaves a frame as a box does", () => {
  const layout = { loja: { x: 0, y: 0, width: 400, height: 300 }, step: { x: 900, y: 0 } };
  const diagram = { projects: [loja], shapes: [{ id: "step", shape: "circle", text: "x" }], layout };
  const inside = after(diagram, { act: "move", id: "step", position: { x: 100, y: 100 } });
  expect(inside.shapes![0]!.project).toBe("loja");
  expect(after(inside, { act: "move", id: "step", position: { x: 900, y: 0 } }).shapes).toEqual(diagram.shapes);
});

test("the boxes of a project that is removed stay where they are", () => {
  const diagram = { projects: [loja, project("other")], elements: [system("a", "loja"), system("b", "other")] };
  const before = drawnIn(JSON.parse(text(diagram)));
  const now = drawnIn(after(diagram, [{ op: "remove", target: { kind: "project", id: "loja" } }]));
  const { loja: _, ...others } = before;
  expect(now).toEqual(others);
});

/** Nothing has a place, and "a" comes before "b", so the place of each one depends on the others. */
const unplaced = {
  projects: [loja],
  elements: [system("a"), system("b"), { ...system("c", "loja"), items: [{ id: "item", type: "component", name: "Item" }] }],
  relations: [{ id: "r", from: "a", to: "b" }],
  shapes: [{ id: "step", shape: "circle", text: "x" }],
  flows: [{ id: "f", from: "b", to: "step" }],
};

test.each<[string, Intent, string[]]>([
  ["a box moves", { act: "move", id: "a", position: { x: 700, y: -900 } }, ["a"]],
  ["a frame moves", { act: "move", id: "loja", position: { x: -900, y: -900 } }, ["loja", "c"]],
  ["a system collapses", { act: "collapse", id: "c", isCollapsed: true }, []],
  ["a box is dropped", { act: "drop", adding: { op: "add", element: { type: "system", name: "new" } }, middle: { x: 0, y: -900 } }, []],
  ["a frame is dropped", { act: "drop", adding: { op: "addProject", name: "new" }, middle: { x: 0, y: -900 } }, []],
  ["a box goes to a project by its field", inProject("a", "loja"), ["a"]],
])("what has no saved place stays where it is when %s", (_, intent, moved) => {
  const before = drawnIn(JSON.parse(text(unplaced)));
  const now = drawnIn(after(unplaced, intent));
  const isStill = (id: string) => now[id]!.x === Math.round(before[id]!.x) && now[id]!.y === Math.round(before[id]!.y);
  expect(Object.keys(before).filter((id) => !isStill(id)).sort()).toEqual([...moved].sort());
});

test("a step is made of what the author did, what it takes and the places, in this order", () => {
  const source = text({ elements: [system("a")] });
  const done = applyOperations(source, stepOf(source, { act: "drop", adding: { op: "addProject", name: "Loja" }, middle: { x: 125, y: 33 } }));
  expect(done).toMatchObject({
    created: [{ kind: "project", id: "loja" }],
    summary: "Added project Loja. Moved project Loja to -135, -127. Put system a in project Loja. Moved system a to 0, 0.",
  });
});

test("a collapsed system opens for what is new inside it, but not for two boxes that the author links", () => {
  const items = ["one", "two"].map((id) => ({ id, type: "component", name: id }));
  const diagram = { elements: [{ ...system("a"), items }], layout: { a: { x: 5, y: 5, collapsed: true } } };
  const isCollapsed = (intent: Intent) => (after(diagram, intent).layout!.a as { collapsed?: boolean }).collapsed ?? false;
  expect(isCollapsed([{ op: "add", parent: "a", element: { type: "component", name: "three" } }])).toBe(false);
  expect(isCollapsed([{ op: "connect", from: "one", to: "two" }])).toBe(false);
  expect(isCollapsed({ act: "link", from: "a", to: "one" })).toBe(true);

  // It stays where it is, also if the same lines put it in a project. The frame grows for it.
  const adding: Intent = [{ op: "add", parent: "a", element: { type: "component", name: "three" } }, ...inProject("a", "loja")];
  const framed = { ...diagram, projects: [loja], layout: { ...diagram.layout, loja: { x: 900, y: 0, width: 300, height: 200 } } };
  expect(after(framed, adding).layout).toEqual({ ...framed.layout, a: { x: 5, y: 5 } });
  expect(isCollapsed([{ op: "set", target: { kind: "element", id: "a" }, field: "stack", value: "Go" }])).toBe(true);
});

test.each([null, 7, "x", [], {}, { x: 1 }, { x: "1", y: 2 }, { x: null, y: 0 }, { x: 1e6, y: 0 }, { x: 0, y: -1e6 }, { x: 1e300, y: 1 }])(
  "%j in the layout is no place, and is one after the next change",
  (entry) => {
    const diagram = { elements: [system("a"), system("b")], layout: { a: entry } };
    expect(drawnIn(JSON.parse(text(diagram)))).toEqual(drawnIn(JSON.parse(text({ ...diagram, layout: {} }))));
    const { layout } = after(diagram, { act: "move", id: "b", position: { x: 9, y: 900 } });
    expect(layout).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 9, y: 900 } });
  },
);

test.each([
  [{ width: 700, height: 500 }, { width: 700, height: 500 }],
  [{}, { width: 520, height: 320 }],
  [{ width: "wide", height: 1e6 }, { width: 520, height: 320 }],
  [{ width: 1, height: -9 }, { width: 180, height: 110 }],
])("a frame with the size %j in the layout is drawn as %j", (saved, drawn) => {
  const diagram = JSON.parse(text({ projects: [loja], layout: { loja: { x: 5, y: 6, ...saved } } }));
  expect(outcomeOf(diagram).places.frames.get("loja")).toEqual({ x: 5, y: 6, ...drawn });
});

test("a place that is too far is written as it was asked for, and the drawing ignores it", () => {
  const source = text({ elements: [system("a")] });
  const done = applyOperations(source, [{ op: "place", layout: { a: { x: 2e6, y: 0 } } }]);
  const diagram = done.ok && JSON.parse(done.source);
  expect(diagram.layout).toEqual({ a: { x: 2e6, y: 0 } });
  expect(drawnIn(diagram)).toEqual({ a: { x: 0, y: 0 } });
});
