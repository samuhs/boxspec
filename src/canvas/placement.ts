import {
  append,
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
import { union, type Box, type Size } from "./box.js";
import { around, FRAME_ROOM, LEAST_FRAME, membersIn, NEW_FRAME } from "./frame-box.js";
import { layoutOf, layoutOfCriterion } from "./generic-shape.js";
import { Room, type Way } from "./room.js";

/** Arrows of a whole system belong to its heading, and not to the items below it. */
export const HEADING_MIDDLE = 26;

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
/** Between two neighbours: room for the arrows and what is written on them. */
const COLUMN_GAP = 200;
const ROW_GAP = 56;
/** Past this height, a column goes on beside itself. */
const MAX_COLUMN_HEIGHT = 1100;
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
  const elements = placeElements(diagram, shownRelations(diagram));
  const shapes = placeShapes(diagram, elements);
  const places = { elements, shapes, frames: placeFrames(diagram, new Map([...elements, ...shapes])) };
  known.set(diagram, places);
  return places;
}

/**
 * Where each system and shared resource is. The positions of the author come from "layout".
 * The others go in the frame of their project, if it has a place, or in columns, below everything,
 * so that every arrow that can goes from left to right.
 */
function placeElements(diagram: Diagram, relations: ResolvedRelation[]): Map<string, ElementBox> {
  const boxes = new Map<string, ElementBox>();
  for (const element of diagram.elements) {
    const { position } = drawnOf(diagram, element.id);
    if (position) boxes.set(element.id, { ...position, ...sizeOf(diagram, element, relations) });
  }

  const shapes = savedShapes(diagram);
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
  const placed = [...boxes.values(), ...frames];
  const top = below([...placed, ...shapes.values()]);
  let x = placed.length ? Math.min(...placed.map((box) => box.x)) : 0;
  const columns = columnsOf(diagram, relations).map((column) => column.filter(({ id }) => !boxes.has(id)));
  // Each project apart, so that no frame goes over another one.
  for (const project of new Set(columns.flat().map((element) => element.project))) {
    const isFramed = project !== undefined;
    const start = top + (isFramed ? FRAME_ROOM.top : 0);
    if (isFramed) x += FRAME_ROOM.side;
    for (const column of columns) {
      let y = start;
      let width = 0;
      for (const element of column) {
        if (element.project !== project) continue;
        const size = sizeOf(diagram, element, relations);
        if (y > start && y + size.height > start + MAX_COLUMN_HEIGHT) {
          x += width + COLUMN_GAP;
          y = start;
          width = 0;
        }
        boxes.set(element.id, { x, y, ...size });
        y += size.height + ROW_GAP;
        width = Math.max(width, size.width);
      }
      if (width) x += width + COLUMN_GAP;
    }
    // The steps without a place go beside these.
    const steps = (diagram.shapes ?? []).filter((shape) => shape.project === project && !shapes.has(shape.id));
    if (isFramed && steps.length > 0) x += Math.max(...steps.map((shape) => layoutOf(shape).width)) + BESIDE;
  }
  return boxes;
}

/** What is taken by the boxes that have a place, and by the frames that do. */
export function roomFor(diagram: Diagram, boxes: Map<string, Box>): Room {
  const members = membersIn(diagram).flatMap(({ id, project }) => {
    const box = boxes.get(id);
    return box ? [{ box, project }] : [];
  });
  const frames = (diagram.projects ?? []).flatMap(({ id }) => {
    const own = members.filter(({ project }) => project === id).map(({ box }) => box);
    const saved = savedFrame(diagram, id);
    const inside = around(own);
    const frame = saved && inside ? union(saved, inside) : (saved ?? inside);
    return frame ? [[id, frame] as const] : [];
  });
  const room = new Room(new Map(frames));
  for (const { box, project } of members) room.add(box, project);
  return room;
}

/**
 * The frame of each project. It is where the author left it, and always goes around all that is in it.
 * One that has nothing and no place goes below everything.
 */
function placeFrames(diagram: Diagram, boxes: Map<string, Box>): Map<string, Box> {
  const { projects = [] } = diagram;
  const room = roomFor(diagram, boxes);
  const known = projects.flatMap(({ id }) => room.frameOf(id) ?? []);
  const all = [...boxes.values(), ...known];
  let x = Math.min(...(all.length > 0 ? all.map((box) => box.x) : [0]));
  const y = below(all);
  return new Map(
    projects.map(({ id }) => {
      const frame = room.frameOf(id);
      if (frame) return [id, frame];
      const own = { ...NEW_FRAME, x, y };
      x += own.width + ROW_GAP;
      return [id, own];
    }),
  );
}

/** Where the author left a frame, and its size. */
export function savedFrame(diagram: Diagram, id: string): Box | undefined {
  const { position, width = NEW_FRAME.width, height = NEW_FRAME.height } = drawnOf(diagram, id);
  if (!position) return undefined;
  return { ...position, width: Math.max(width, LEAST_FRAME.width), height: Math.max(height, LEAST_FRAME.height) };
}

/** Under all the boxes, with some room. */
function below(boxes: Box[]): number {
  return boxes.length > 0 ? Math.max(...boxes.map(({ y, height }) => y + height)) + ROW_GAP : 0;
}

function savedShapes(diagram: Diagram): Map<string, Box> {
  return new Map(
    (diagram.shapes ?? []).flatMap((shape) => {
      const { position } = drawnOf(diagram, shape.id);
      const { width, height } = layoutOf(shape);
      return position ? [[shape.id, { ...position, width, height }] as const] : [];
    }),
  );
}

/** From a box to the first shape beside it, and between two shapes that have an arrow between them. */
const BESIDE = 80;
const STEP_GAP = 52;

/**
 * Where each generic shape is. Those that the author did not place follow the arrows: beside the element
 * that they start at, and one below the other. They go around everything that has a place already, so that
 * they never move an element and another one at the end moves none of them.
 */
function placeShapes(diagram: Diagram, elements: Map<string, ElementBox>): Map<string, Box> {
  const places = savedShapes(diagram);
  const { shapes = [], flows = [] } = diagram;
  if (places.size === shapes.length) return places;
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  /** The box of each element, also for its items, and how far down in it their arrows are. */
  const anchors = new Map(
    endsIn(diagram).map((end) => {
      const box = elements.get(end.element.id)!;
      const { y, middle } = touchOf(shownEnd(diagram, end), box);
      return [endId(end), { box, middle: y + middle }];
    }),
  );

  const room = roomFor(diagram, new Map<string, Box>([...elements, ...places]));
  /** On which side of its element a row of steps is. The branches open to that side. */
  const sides = new Map<string, "left" | "right">();
  const put = ({ id, project }: GenericShape, box: Box, side: "left" | "right" = "right") => {
    places.set(id, box);
    room.add(box, project);
    sides.set(id, side);
  };
  const projects = new Map(membersIn(diagram).map((member) => [member.id, member.project]));
  for (const { id, project, items = [] } of diagram.elements.filter(isSystem)) {
    for (const item of items) projects.set(item.id, project);
  }
  /** What follows something of another project goes to its own frame, if that has a place, and not beside it. */
  const goesToItsFrame = ({ project }: GenericShape, near: string) =>
    project !== projects.get(near) && room.frameOf(project) !== undefined;
  const putBeside = (shape: GenericShape, id: string, { box, middle }: { box: Box; middle: number }) => {
    const { width, height } = layoutOf(shape);
    const { project } = shape;
    if (goesToItsFrame(shape, id)) return put(shape, { ...room.inside(project!, { width, height }), width, height });
    const y = box.y + middle - height / 2;
    const right = room.clear({ x: box.x + box.width + BESIDE, y, width, height }, "down", project);
    const left = room.clear({ x: box.x - BESIDE - width, y, width, height }, "down", project);
    // Inside its frame, if one of them is. If not, where it is closer to the element.
    const inFrame = project === undefined ? undefined : [right, left].find((place) => room.fits(place, project));
    const best = inFrame ?? room.best(left.y < right.y ? [left, right] : [right, left], project);
    put(shape, best, best === left ? "left" : "right");
  };
  /** Those with a shape after them already. Another one after them is a branch, and goes beside it. */
  const followed = new Set<string>();
  /** After a shape or, for one that comes before it, above. */
  const putNear = (shape: GenericShape, id: string, isBefore: boolean) => {
    const near = places.get(id)!;
    const { width, height } = layoutOf(shape);
    if (goesToItsFrame(shape, id)) {
      return put(shape, { ...room.inside(shape.project!, { width, height }), width, height });
    }
    const side = sides.get(id) ?? "right";
    const y = isBefore ? near.y - STEP_GAP - height : near.y + near.height + STEP_GAP;
    const ways: Way[] = isBefore || followed.has(id) ? [side] : ["down", side];
    if (!isBefore) followed.add(id);
    const start = { x: near.x + (near.width - width) / 2, y, width, height };
    put(shape, room.best(ways.map((way) => room.clear(start, way, shape.project)), shape.project), side);
  };

  const everything = [...room.boxes, ...(diagram.projects ?? []).flatMap(({ id }) => room.frameOf(id) ?? [])];
  const row = { x: Math.min(0, ...everything.map(({ x }) => x)), y: below(everything) };
  const arriving = new Map<string, string[]>();
  const leaving = new Map<string, string[]>();
  for (const { from, to } of flows) {
    if (from === to) continue;
    if (byId.has(to)) append(arriving, to, from);
    if (byId.has(from)) append(leaving, from, to);
  }
  const isPlaced = (id: string) => anchors.has(id) || places.has(id);
  const follow = (shape: GenericShape, links: Map<string, string[]>): boolean => {
    const id = links.get(shape.id)?.find(isPlaced);
    if (id === undefined) return false;
    const anchor = anchors.get(id);
    if (anchor) putBeside(shape, id, anchor);
    else putNear(shape, id, links === leaving);
    return true;
  };
  /** Places all those that can be reached from what has a place, always in the order of the file. */
  const placeLinked = (wanted: GenericShape[]) => {
    let left = wanted;
    for (;;) {
      const others = left.filter((shape) => !follow(shape, arriving));
      if (others.length < left.length) {
        left = others;
        continue;
      }
      const before = left.findIndex((shape) => follow(shape, leaving));
      if (before < 0) return left;
      left = left.toSpliced(before, 1);
    }
  };

  // Those that are linked to nothing with a place come first, so that a new step does not move them.
  const linked = new Set([...anchors.keys(), ...places.keys()]);
  const waiting = [...linked];
  const neighbours = new Map<string, string[]>();
  for (const { from, to } of flows) {
    append(neighbours, from, to);
    append(neighbours, to, from);
  }
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    for (const other of neighbours.get(id) ?? []) {
      if (linked.has(other)) continue;
      linked.add(other);
      waiting.push(other);
    }
  }
  const unplaced = shapes.filter(({ id }) => !places.has(id));
  let loose = unplaced.filter(({ id }) => !linked.has(id));
  while (loose.length > 0) {
    const start = loose.find(({ id }) => !arriving.has(id)) ?? loose[0]!;
    const { width, height } = layoutOf(start);
    const { project } = start;
    const isInFrame = project !== undefined && room.frameOf(project);
    const place = isInFrame ? room.inside(project, { width, height }) : room.clear({ ...row, width, height }, "right", project);
    put(start, { ...place, width, height });
    loose = placeLinked(loose.filter((shape) => shape !== start));
  }
  placeLinked(unplaced.filter(({ id }) => linked.has(id)));
  return places;
}

/** Whoever starts a relation comes before whoever it reaches, except where the relations go round in a circle. */
function columnsOf(diagram: Diagram, relations: ResolvedRelation[]): DiagramElement[][] {
  type Element = DiagramElement;
  const next = new Map<Element, Set<Element>>(diagram.elements.map((element) => [element, new Set()]));
  for (const { from, to } of relations.filter(isContract)) next.get(from.element)!.add(to.element);

  // Depth first: an element is finished after all that it reaches, and an arrow back to an open one is a circle.
  const state = new Map<Element, "open" | "finished">();
  const finished: Element[] = [];
  const forward = new Map<Element, Element[]>();
  const visit = (element: Element) => {
    state.set(element, "open");
    forward.set(element, [...next.get(element)!].filter((target) => state.get(target) !== "open"));
    for (const target of forward.get(element)!) if (!state.has(target)) visit(target);
    state.set(element, "finished");
    finished.push(element);
  };
  for (const element of diagram.elements) if (!state.has(element)) visit(element);

  const column = new Map<Element, number>();
  for (const element of finished.toReversed()) {
    const own = column.get(element) ?? 0;
    column.set(element, own);
    for (const target of forward.get(element)!) column.set(target, Math.max(column.get(target) ?? 0, own + 1));
  }
  const columns: Element[][] = [];
  for (const element of diagram.elements) (columns[column.get(element)!] ??= []).push(element);
  return columns;
}

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(Math.max(value, min), max));
}
