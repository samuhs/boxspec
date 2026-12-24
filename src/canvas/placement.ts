import {
  append,
  elementStatus,
  isContract,
  isSystem,
  itemStatus,
  resolveRelations,
  type Diagram,
  type End,
  type GenericShape,
  type Operation,
  type ResolvedRelation,
  type SharedResource,
  type System,
} from "../core/index.js";
import { overlaps, type Point } from "./arrow-path.js";
import { layoutOf } from "./generic-shape.js";

/** Arrows of a whole system belong to its heading, and not to the items below it. */
export const HEADING_MIDDLE = 26;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
export function lanesIn(element: System | SharedResource, relations: ResolvedRelation[]): Map<string, number> {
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
export function isCollapsed(diagram: Diagram, element: System | SharedResource): boolean {
  const saved: unknown = diagram.layout?.[element.id];
  const isChosen = typeof saved === "object" && saved !== null && "collapsed" in saved && saved.collapsed === true;
  return isChosen && isSystem(element) && Boolean(element.items?.length);
}

/** The collapsed system that would hide what the operations create: an item, or a relation that stays inside it. */
export function systemToOpen(diagram: Diagram, operations: Operation[]): System | undefined {
  const holds = ({ id, items = [] }: System, wanted: string) => id === wanted || items.some((item) => item.id === wanted);
  return diagram.elements.filter(isSystem).find(
    (system) =>
      isCollapsed(diagram, system) &&
      operations.some(
        (operation) =>
          (operation.op === "add" && operation.parent === system.id) ||
          (operation.op === "connect" && holds(system, operation.from) && holds(system, operation.to)),
      ),
  );
}

/**
 * What to do when the author moves or collapses a box. The boxes without a position go along,
 * as they are now: otherwise they would all jump, because their places depend on those that have one.
 */
export function placing(
  diagram: Diagram,
  id: string,
  change: { position?: Point; collapsed?: boolean },
): Operation[] {
  const boxes = placeAll(diagram);
  // A position that the author wrote stays as it is until the box moves.
  const kept = change.position ? undefined : savedPosition(diagram.layout?.[id]);
  const position = kept ?? rounded(change.position ?? boxes.get(id)!);
  const { collapsed } = change;
  const own = { ...position, ...(collapsed !== undefined && { collapsed }) };
  return [{ op: "place", layout: Object.fromEntries([[id, own]]) }, ...keepingOthers(diagram, boxes, id, position)];
}

/** What to do when the author drops a new box or shape in the drawing, which does not have it yet. */
export function placingNew(diagram: Diagram, id: string, point: Point): Operation[] {
  const position = rounded(point);
  const boxes = placeAll(diagram);
  return [{ op: "place", layout: Object.fromEntries([[id, position]]) }, ...keepingOthers(diagram, boxes, id, position)];
}

function keepingOthers(diagram: Diagram, boxes: Map<string, Box>, id: string, position: Point): Operation[] {
  const others = [...boxes]
    .filter(([other]) => other !== id && !savedPosition(diagram.layout?.[other]))
    .map(([other, box]) => [other, rounded(box)] as const);
  return others.length > 0 ? [{ op: "place", layout: Object.fromEntries([[id, position], ...others]) }] : [];
}

function rounded({ x, y }: Point): Point {
  return { x: Math.round(x), y: Math.round(y) };
}

/** The relations as the drawing shows them: those with an item of a collapsed system end at the system. */
export function shownRelations(diagram: Diagram): ResolvedRelation[] {
  const atBox = (end: End): End => (isCollapsed(diagram, end.element) ? { element: end.element } : end);
  return resolveRelations(diagram)
    .filter((relation) => {
      const { from, to } = relation;
      const hasItem = from.item !== undefined || to.item !== undefined;
      return isContract(relation) || !hasItem || !isCollapsed(diagram, from.element);
    })
    .map((relation) => ({ ...relation, from: atBox(relation.from), to: atBox(relation.to) }));
}

/** Of a system or shared resource. */
export interface ElementBox extends Box {
  /** Of the items inside it. The rest of the width is for the arrows between them. */
  itemWidth: number;
}

type Size = Omit<ElementBox, "x" | "y">;

function sizeOf(diagram: Diagram, element: System | SharedResource, relations: ResolvedRelation[]): Size {
  // About the width of a letter in the font of the names, plus the status beside it.
  const nameWidth = (name: string, letter: number, status: string) => name.length * letter + status.length * 8 + 60;
  const isClosed = isCollapsed(diagram, element);
  const header = HEADING_ICON + nameWidth(element.name, 9.4, elementStatus(element)) + (isClosed ? 70 : 0); // The number of items.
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

/** Of a system without items, or of a shared resource, that is not in the diagram yet. */
export function newBoxSize(diagram: Diagram, { type, name }: { type: string; name: string }): Size {
  return sizeOf(diagram, { id: "", type, name } as System | SharedResource, []);
}

/**
 * Where each system and shared resource is. The positions of the author come from "layout".
 * The others go in columns, below those, so that every arrow that can goes from left to right.
 */
export function placeElements(diagram: Diagram, relations: ResolvedRelation[]): Map<string, ElementBox> {
  const boxes = new Map<string, ElementBox>();
  for (const element of diagram.elements) {
    const position = savedPosition(diagram.layout?.[element.id]);
    if (position) boxes.set(element.id, { ...position, ...sizeOf(diagram, element, relations) });
  }

  const placed = [...boxes.values()];
  const top = below([...placed, ...savedShapes(diagram).values()]);
  let x = placed.length ? Math.min(...placed.map((box) => box.x)) : 0;
  for (const column of columnsOf(diagram, relations)) {
    let y = top;
    let width = 0;
    for (const element of column) {
      if (boxes.has(element.id)) continue;
      const size = sizeOf(diagram, element, relations);
      if (y > top && y + size.height > top + MAX_COLUMN_HEIGHT) {
        x += width + COLUMN_GAP;
        y = top;
        width = 0;
      }
      boxes.set(element.id, { x, y, ...size });
      y += size.height + ROW_GAP;
      width = Math.max(width, size.width);
    }
    if (width) x += width + COLUMN_GAP;
  }
  return boxes;
}

/** Under all the boxes, with some room. */
function below(boxes: Box[]): number {
  return boxes.length > 0 ? Math.max(...boxes.map(({ y, height }) => y + height)) + ROW_GAP : 0;
}

/** Every element and shape, by its id. */
function placeAll(diagram: Diagram): Map<string, Box> {
  const elements = placeElements(diagram, shownRelations(diagram));
  return new Map<string, Box>([...elements, ...placeShapes(diagram, elements)]);
}

function savedShapes({ shapes = [], layout }: Diagram): Map<string, Box> {
  return new Map(
    shapes.flatMap((shape) => {
      const position = savedPosition(layout?.[shape.id]);
      const { width, height } = layoutOf(shape);
      return position ? [[shape.id, { ...position, width, height }] as const] : [];
    }),
  );
}

/** From a box to the first shape beside it, and between two shapes that have an arrow between them. */
const BESIDE = 80;
const STEP_GAP = 52;
/** The least between two boxes. */
const CLEARANCE = 24;

/**
 * Where each generic shape is. Those that the author did not place follow the arrows: beside the element
 * that they start at, and one below the other. They go around everything that has a place already, so that
 * they never move an element and another one at the end moves none of them.
 */
export function placeShapes(diagram: Diagram, elements: Map<string, ElementBox>): Map<string, Box> {
  const places = savedShapes(diagram);
  const { shapes = [], flows = [] } = diagram;
  if (places.size === shapes.length) return places;
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  /** The box of each system and of each of its items, where they are shown. */
  const anchors = new Map<string, { box: Box; middle: number }>();
  for (const element of diagram.elements) {
    const box = elements.get(element.id)!;
    anchors.set(element.id, { box, middle: isSystem(element) ? HEADING_MIDDLE : box.height / 2 });
    if (!isSystem(element)) continue;
    const isClosed = isCollapsed(diagram, element);
    (element.items ?? []).forEach(({ id }, index) => {
      const item = itemBox(index, box.itemWidth);
      anchors.set(id, { box, middle: isClosed ? HEADING_MIDDLE : item.y + item.height / 2 });
    });
  }

  const taken: Box[] = [...elements.values(), ...places.values()];
  /** On which side of its element a row of steps is. The branches open to that side. */
  const sides = new Map<string, "left" | "right">();
  const put = ({ id }: GenericShape, box: Box, side: "left" | "right" = "right") => {
    places.set(id, box);
    taken.push(box);
    sides.set(id, side);
  };
  /**
   * Moves a box one way until it touches nothing. The places are whole numbers: with the decimals of a
   * file written by hand, a sum can fall just short of the last box, and this would never end.
   */
  const clear = (box: Box, way: "left" | "right" | "down"): Box => {
    let free = box;
    for (;;) {
      const { x, y, width, height } = free;
      const room = { x: x - CLEARANCE, y: y - CLEARANCE, width: width + 2 * CLEARANCE, height: height + 2 * CLEARANCE };
      const blocker = taken.find((other) => overlaps(room, other));
      if (!blocker) return free;
      if (way === "down") free = { ...free, y: Math.ceil(blocker.y + blocker.height) + CLEARANCE };
      if (way === "right") free = { ...free, x: Math.ceil(blocker.x + blocker.width) + CLEARANCE };
      if (way === "left") free = { ...free, x: Math.floor(blocker.x) - CLEARANCE - width };
    }
  };
  const putBeside = (shape: GenericShape, { box, middle }: { box: Box; middle: number }) => {
    const { width, height } = layoutOf(shape);
    const y = box.y + middle - height / 2;
    const right = clear({ x: box.x + box.width + BESIDE, y, width, height }, "down");
    const left = clear({ x: box.x - BESIDE - width, y, width, height }, "down");
    if (left.y < right.y) put(shape, left, "left");
    else put(shape, right);
  };
  /** Those with a shape after them already. Another one after them is a branch, and goes beside it. */
  const followed = new Set<string>();
  /** After a shape or, for one that comes before it, above. */
  const putNear = (shape: GenericShape, id: string, isBefore: boolean) => {
    const near = places.get(id)!;
    const { width, height } = layoutOf(shape);
    const side = sides.get(id) ?? "right";
    const y = isBefore ? near.y - STEP_GAP - height : near.y + near.height + STEP_GAP;
    const way = isBefore || followed.has(id) ? side : "down";
    if (!isBefore) followed.add(id);
    put(shape, clear({ x: near.x + (near.width - width) / 2, y, width, height }, way), side);
  };

  const row = { x: Math.min(0, ...taken.map(({ x }) => x)), y: below(taken) };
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
    if (anchor) putBeside(shape, anchor);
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
    put(start, clear({ ...row, width, height }, "right"));
    loose = placeLinked(loose.filter((shape) => shape !== start));
  }
  placeLinked(unplaced.filter(({ id }) => linked.has(id)));
  return places;
}

/** `layout` accepts anything, so what is not a position counts as none. */
function savedPosition(value: unknown): { x: number; y: number } | undefined {
  if (typeof value !== "object" || value === null || !("x" in value) || !("y" in value)) return undefined;
  const { x, y } = value;
  const isUsable = (number: unknown): number is number => typeof number === "number" && Math.abs(number) < 1e6;
  return isUsable(x) && isUsable(y) ? { x, y } : undefined;
}

/** Whoever starts a relation comes before whoever it reaches, except where the relations go round in a circle. */
function columnsOf(diagram: Diagram, relations: ResolvedRelation[]): (System | SharedResource)[][] {
  type Element = System | SharedResource;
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
