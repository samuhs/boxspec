import {
  drawnOf,
  elementStatus,
  endId,
  endsIn,
  isContract,
  isShape,
  isSystem,
  itemStatus,
  resolveRelations,
  type Adding,
  type Diagram,
  type End,
  type FlowEnd,
  type GenericShape,
  type ResolvedRelation,
  type DiagramElement,
  type SharedResource,
  type System,
} from "../core/index.js";
import { arrange, arrangeAround, type Block, type Link } from "./arrange.js";
import { union, type Box, type Size } from "./box.js";
import { NEW_FRAME, placeFrames, roomFor, type Room } from "./frame-box.js";
import { layoutOf, layoutOfCriterion, placesOfShapes, savedPlacesOf, type ShapeAnchor } from "./generic-shape.js";
import { stepBlocksOf } from "./step-block.js";

/** Arrows of a whole system belong to its heading, and not to the items below it. */
export const HEADING_MIDDLE = 26;

/** Arrows leave a little below where they arrive, so that two opposite ones stay apart. */
export const ENDS = { arrive: -6, leave: 6 };

/** Sizes in pixels. They come from the content and not from the screen, so a diagram always opens the same way. */
const HEADER_HEIGHT = 66;
const ITEM_HEIGHT = 48;
const ITEM_GAP = 8;
const PADDING = 14;
const RESOURCE_HEIGHT = 96;
/** What the drawing before a name takes. */
const HEADING_ICON = 36;
const ITEM_ICON = 26;
const MIN_WIDTH = 250;
const MAX_WIDTH = 460;
/** How much closer a logic is to what it follows than two systems are, because less is written on its arrow. */
const CLOSER = 100;
/** How many arrows between systems the one to a logic counts as, so that it stays beside its endpoint. */
const NEAR = 4;
/** From a box to the first arrow that turns back beside it, and from that one to the next. */
const FIRST_LANE = 14;
const LANE = 9;

/** The arrows that stay in one element run beside its items, each in a lane where it touches no other. */
export function lanesIn(element: DiagramElement, relations: ResolvedRelation[]): Map<string, number> {
  const rowOf = ({ item }: End) => (item && isSystem(element) ? element.items!.indexOf(item) : -1);
  const spans = relations
    .filter((relation) => !isContract(relation) && relation.from.element === element)
    .map(({ details, from, to }) => {
      // An arrow leaves a little below where another arrives, even in the same row.
      const rows = [rowOf(from) + 0.1, rowOf(to) - 0.1];
      return { id: details.id, start: Math.min(...rows), end: Math.max(...rows) };
    })
    .sort((a, b) => a.end - a.start - (b.end - b.start));
  const lanes: (typeof spans)[] = [];
  const found = new Map<string, number>();
  for (const span of spans) {
    let lane = lanes.findIndex((others) => others.every(({ start, end }) => span.end <= start || end <= span.start));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane]!.push(span);
    found.set(span.id, lane);
  }
  return found;
}

export function laneOffset(lane: number): number {
  return FIRST_LANE + lane * LANE;
}

export function itemBox(index: number, width: number): Box {
  return {
    x: PADDING,
    y: HEADER_HEIGHT + index * (ITEM_HEIGHT + ITEM_GAP),
    width,
    height: ITEM_HEIGHT,
  };
}

/** Only its heading is shown, as the author chose. */
export function isCollapsed(diagram: Diagram, element: DiagramElement): boolean {
  return isSystem(element) && Boolean(element.items?.length) && drawnOf(diagram, element.id).isCollapsed;
}

/** Where an end is in the drawing. A collapsed system stands for its items. */
export function shownEnd<Any extends FlowEnd>(diagram: Diagram, end: Any): Any | End {
  return !isShape(end) && isCollapsed(diagram, end.element) ? { element: end.element } : end;
}

const shown = new WeakMap<Diagram, ResolvedRelation[]>();

/** The relations that are drawn, between what stands for their ends. As in `placeAll`, asking again costs nothing. */
export function shownRelations(diagram: Diagram): ResolvedRelation[] {
  const before = shown.get(diagram);
  if (before) return before;
  const relations = resolveRelations(diagram)
    .filter((relation) => {
      const { from, to } = relation;
      const hasItem = from.item !== undefined || to.item !== undefined;
      return isContract(relation) || !hasItem || !isCollapsed(diagram, from.element);
    })
    .map((relation) => ({ ...relation, from: shownEnd(diagram, relation.from), to: shownEnd(diagram, relation.to) }));
  shown.set(diagram, relations);
  return relations;
}

/** What arrows touch, from the corner of the box of its element, and how far down in it they do. */
export function touchOf({ element, item }: End, { width, height, itemWidth }: ElementBox): Box & { middle: number } {
  if (!isSystem(element)) return { x: 0, y: 0, width, height, middle: height / 2 };
  if (!item) return { x: 0, y: 0, width, height, middle: HEADING_MIDDLE };
  const row = itemBox(element.items!.indexOf(item), itemWidth);
  return { ...row, middle: row.height / 2 };
}

/** Of a system or shared resource. */
export interface ElementBox extends Box {
  /** Of the items inside it. The rest of the width is for the arrows between them. */
  itemWidth: number;
}

type ElementSize = Omit<ElementBox, "x" | "y">;

function sizeOf(diagram: Diagram, element: DiagramElement, relations: ResolvedRelation[]): ElementSize {
  // About the width of a letter in the font of the names, plus the status beside it.
  const nameWidth = (name: string, letter: number, status: string) => name.length * letter + status.length * 8 + 60;
  const isClosed = isCollapsed(diagram, element);
  const header = HEADING_ICON + nameWidth(element.name, 9.4, elementStatus(element)) + (isClosed ? 70 : 0); // The number of items.
  if (element.type === "decisionCriterion") {
    const { width, height } = layoutOfCriterion(element.rule);
    return { width, height, itemWidth: 0 };
  }
  if (!isSystem(element)) {
    return { width: clamp(header, MIN_WIDTH, MAX_WIDTH), height: RESOURCE_HEIGHT, itemWidth: 0 };
  }
  const items = isClosed ? [] : (element.items ?? []);
  const lanes = new Set(lanesIn(element, relations).values()).size;
  const gutter = lanes ? laneOffset(lanes - 1) : 0;
  const widest = Math.max(
    header - 2 * PADDING - gutter,
    ...items.map((item) => ITEM_ICON + nameWidth(item.name, 7.9, item.status ? itemStatus(item, element) : "")),
  );
  const itemWidth = clamp(widest, MIN_WIDTH - 2 * PADDING, MAX_WIDTH - 2 * PADDING);
  return {
    width: itemWidth + 2 * PADDING + gutter,
    height: HEADER_HEIGHT + (items.length ? items.length * (ITEM_HEIGHT + ITEM_GAP) - ITEM_GAP + PADDING : 0),
    itemWidth,
  };
}

/** Of a box, shape or frame that is not in the diagram yet. */
export function sizeOfNew(diagram: Diagram, adding: Adding): Size {
  switch (adding.op) {
    case "add": {
      const { type, name } = adding.element;
      return sizeOf(diagram, { id: "", type, name } as DiagramElement, []);
    }
    case "addShape":
      return layoutOf(adding as Pick<GenericShape, "shape" | "text">);
    case "addProject":
      return NEW_FRAME;
  }
}

/** Where everything is, by its id. */
export interface Places {
  /** Systems and shared resources. */
  elements: Map<string, ElementBox>;
  shapes: Map<string, Box>;
  /** Of the projects. */
  frames: Map<string, Box>;
}

const known = new WeakMap<Diagram, Places>();

/** Asking again costs nothing, because no one here changes a diagram that was read: a change gives another one. */
export function placeAll(diagram: Diagram): Places {
  const before = known.get(diagram);
  if (before) return before;
  const { elements, shapes: steps } = placeElements(diagram, shownRelations(diagram));
  const saved = new Map([...savedPlacesOf(diagram), ...steps]);
  const shapes =
    saved.size === (diagram.shapes ?? []).length
      ? saved
      : placesOfShapes(diagram, saved, anchorsOf(diagram, elements), roomFor(diagram, new Map<string, Box>([...elements, ...saved])));
  const places = { elements, shapes, frames: placeFrames(diagram, new Map([...elements, ...shapes])) };
  known.set(diagram, places);
  return places;
}

/**
 * Where each system and shared resource is. The positions of the author come from "layout".
 * The others go in the frame of their project, if it has a place, or beside what they are linked to. Without any
 * place in the file, `arrange` chooses all of them.
 */
function placeElements(diagram: Diagram, relations: ResolvedRelation[]): Pick<Places, "elements" | "shapes"> {
  const boxes = new Map<string, ElementBox>();
  for (const element of diagram.elements) {
    const { position } = drawnOf(diagram, element.id);
    if (position) boxes.set(element.id, { ...position, ...sizeOf(diagram, element, relations) });
  }

  const shapes = savedPlacesOf(diagram);
  const room = roomFor(diagram, new Map([...boxes, ...shapes]));
  for (const element of diagram.elements) {
    const { id, project } = element;
    if (boxes.has(id) || project === undefined || !room.frameOf(project)) continue;
    const size = sizeOf(diagram, element, relations);
    const { x, y } = room.inside(project, size);
    boxes.set(id, { x, y, ...size });
    room.add(boxes.get(id)!, project);
  }

  const frames = (diagram.projects ?? []).flatMap(({ id }) => room.frameOf(id) ?? []);
  const blocks = blocksOf(diagram, relations, new Set(boxes.keys()), room);
  const placed = new Map<string, Box>([...boxes, ...shapes]);
  const blockOf = new Map<string, string>([
    ...[...placed.keys()].map((id) => [id, id] as const),
    ...blocks.flatMap((block) => [...block.elements.keys(), ...block.shapes.keys()].map((id) => [id, block.id] as const)),
  ]);
  // A flow can touch an item, which is where its system is.
  for (const { element, item } of endsIn(diagram)) if (item) blockOf.set(item.id, blockOf.get(element.id)!);
  const links = linksBetween(diagram, relations, blockOf);
  const obstacles = [...placed.values(), ...frames];
  const corners = obstacles.length > 0 ? arrangeAround(blocks, links, placed, obstacles) : arrange(blocks, links);
  const found = new Map<string, Box>();
  for (const { id, elements, shapes: steps } of blocks) {
    const corner = corners.get(id)!;
    const moved = <Any extends Box>(box: Any): Any => ({ ...box, x: corner.x + box.x, y: corner.y + box.y });
    for (const [element, box] of elements) boxes.set(element, moved(box));
    for (const [step, box] of steps) found.set(step, moved(box));
  }
  return { elements: boxes, shapes: found };
}

/** What stays together: a project with its steps, or a box in none with those that follow it, or just such steps. Its places are from its corner. */
interface PlacedBlock extends Block {
  elements: Map<string, ElementBox>;
  shapes: Map<string, Box>;
}

/** All that has no place yet and follows nothing that has one. */
function blocksOf(diagram: Diagram, relations: ResolvedRelation[], placed: Set<string>, room: Room): PlacedBlock[] {
  const groups = new Map<string, { project: string | undefined; elements: DiagramElement[]; shapes: GenericShape[] }>();
  const groupOf = new Map<string, string>();
  for (const element of diagram.elements) {
    if (placed.has(element.id)) continue;
    const id = element.project ?? element.id;
    if (!groups.has(id)) groups.set(id, { project: element.project, elements: [], shapes: [] });
    groups.get(id)!.elements.push(element);
    groupOf.set(element.id, id);
    if (isSystem(element)) for (const item of element.items ?? []) groupOf.set(item.id, id);
  }

  // A step goes with its project or, without one, with what comes before it. After a project it stays out of the frame.
  let waiting = (diagram.shapes ?? []).filter(({ id }) => !drawnOf(diagram, id).position);
  const join = (shape: GenericShape, group: string) => {
    groups.get(group)!.shapes.push(shape);
    groupOf.set(shape.id, group);
  };
  for (const shape of waiting) {
    const { project } = shape;
    if (project === undefined) continue;
    if (!groups.has(project) && !room.frameOf(project)) groups.set(project, { project, elements: [], shapes: [] });
    if (groups.has(project)) join(shape, project);
  }
  for (let count = -1; count !== waiting.length; ) {
    waiting = waiting.filter(({ id }) => !groupOf.has(id));
    count = waiting.length;
    for (const { from, to } of diagram.flows ?? []) {
      const shape = waiting.find(({ id, project }) => id === to && project === undefined && !groupOf.has(id));
      const before = groupOf.get(from);
      if (!shape || before === undefined) continue;
      const isInFrame = groups.get(before)!.project !== undefined;
      if (isInFrame) groups.set(shape.id, { project: undefined, elements: [], shapes: [] });
      join(shape, isInFrame ? shape.id : before);
    }
    waiting = waiting.filter(({ id }) => !groupOf.has(id));
  }

  return [...groups].map(([id, { project, elements, shapes }]) => {
    const sizes = new Map(elements.map((element) => [element.id, sizeOf(diagram, element, relations)]));
    const logics = stepBlocksOf(shapes, diagram.flows, layoutOf);
    const members = new Map([
      ...elements.flatMap((element) => [element, ...(isSystem(element) ? (element.items ?? []) : [])].map(({ id: end }) => [end, element.id] as const)),
      ...logics.flatMap((logic) => [...logic.steps.keys()].map((step) => [step, logic.id] as const)),
    ]);
    const corners = arrange(
      [
        ...elements.map((element) => ({ id: element.id, ...sizes.get(element.id)! })),
        ...logics.map((logic) => ({ id: logic.id, width: Math.max(logic.width - CLOSER, 1), height: logic.height })),
      ],
      linksBetween(diagram, relations, members).flatMap((link) =>
        logics.some(({ id: logic }) => logic === link.from || logic === link.to) ? new Array<Link>(NEAR).fill(link) : [link],
      ),
    );
    const boxes = new Map(elements.map((element) => [element.id, { ...corners.get(element.id)!, ...sizes.get(element.id)! }]));
    const steps = new Map(
      logics.flatMap((logic) => {
        const { x, y } = corners.get(logic.id)!;
        return [...logic.steps].map(([step, box]) => [step, { ...box, x: x - CLOSER + box.x, y: y + box.y }] as const);
      }),
    );
    const own: Diagram = { ...diagram, elements, shapes, projects: (diagram.projects ?? []).filter((other) => other.id === project) };
    const inside = new Map<string, Box>([...boxes, ...steps]);
    const frames = placeFrames(own, inside);
    const all = [...inside.values(), ...frames.values()];
    const { x, y, width, height } = all.reduce(union);
    const fromCorner = <Any extends Box>(places: Map<string, Any>) =>
      new Map([...places].map(([key, box]) => [key, { ...box, x: box.x - x, y: box.y - y }]));
    return { id, width, height, elements: fromCorner(boxes), shapes: fromCorner(steps) };
  });
}

/** The arrows from one block to another. */
function linksBetween(diagram: Diagram, relations: ResolvedRelation[], blockOf: Map<string, string>): Link[] {
  const ends = [
    ...relations.map(({ from, to }) => [from.element.id, to.element.id] as const),
    ...(diagram.flows ?? []).map(({ from, to }) => [from, to] as const),
  ];
  return ends.flatMap(([from, to]) => {
    const [start, end] = [blockOf.get(from), blockOf.get(to)];
    return start === undefined || end === undefined ? [] : [{ from: start, to: end }];
  });
}

/** Where a flow touches each element and item, from the boxes that already have a place. */
function anchorsOf(diagram: Diagram, elements: Map<string, ElementBox>): Map<string, ShapeAnchor> {
  return new Map(
    endsIn(diagram).map((end) => {
      const box = elements.get(end.element.id)!;
      const { y, middle } = touchOf(shownEnd(diagram, end), box);
      return [endId(end), { box, middle: y + middle }];
    }),
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(value, min), max));
}
