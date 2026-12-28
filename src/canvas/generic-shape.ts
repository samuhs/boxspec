import {
  append,
  drawnOf,
  isSystem,
  type Diagram,
  type GenericShape,
} from "../core/index.js";
import { ROW_GAP } from "./arrange.js";
import type { Box, Point } from "./box.js";
import { membersIn, type Room, type Way } from "./frame-box.js";
import { stepBlocksOf, type StepBlock } from "./step-block.js";

type Form = GenericShape["shape"];

/** Of a letter in the font of the shapes, and of a line. */
const LETTER = 7.9;
const LINE = 18;

/** How many letters a line can have, and how much wider than high a text should be. */
const LINES: Record<Form, { min: number; max: number; spread: number }> = {
  rectangle: { min: 20, max: 48, spread: 5.5 },
  circle: { min: 10, max: 40, spread: 2.6 },
  diamond: { min: 12, max: 44, spread: 5 },
  triangle: { min: 10, max: 40, spread: 4 },
};

/** The size of a shape, and its text in lines that fit in it. */
export interface ShapeLayout {
  width: number;
  height: number;
  lines: string[];
  /** Whether the author broke the lines, such as in a piece of code. Then they all start at the same place. */
  isInLines: boolean;
  /** Where the first line starts, from the top of the shape. */
  textTop: number;
}

/** The decision criterion reuses the diamond, with its label and at most two lines of the rule. */
export function layoutOfCriterion(rule: string | undefined): ShapeLayout {
  const criterion = (rule ?? "").trim();
  const ruleLines = criterion ? wrap(criterion, LINES.diamond).slice(0, 2) : [];
  const lines = ["Decision criterion", ...ruleLines];
  const text = { width: Math.max(...lines.map(widthOf)) * LETTER, height: lines.length * LINE };
  return { lines, isInLines: true, ...sizeAround("diamond", text) };
}

const layouts = new WeakMap<object, ShapeLayout>();

/**
 * The shape grows with its text, so nothing is ever cut. The size comes from the text and not from
 * the screen, so that a diagram always opens the same way.
 */
export function layoutOf(shape: Pick<GenericShape, "shape" | "text">): ShapeLayout {
  const known = layouts.get(shape);
  if (known) return known;
  const lines = wrap(shape.text, LINES[shape.shape]);
  const text = { width: Math.max(...lines.map(widthOf)) * LETTER, height: lines.length * LINE };
  const layout = { lines, isInLines: /[\r\n]/.test(shape.text.trim()), ...sizeAround(shape.shape, text) };
  layouts.set(shape, layout);
  return layout;
}

function sizeAround(form: Form, text: { width: number; height: number }): Pick<ShapeLayout, "width" | "height" | "textTop"> {
  const centred = (width: number, height: number) => ({
    width: Math.ceil(width),
    height: Math.ceil(height),
    textTop: (Math.ceil(height) - text.height) / 2,
  });
  switch (form) {
    case "rectangle":
      return centred(Math.max(120, text.width + 28), Math.max(48, text.height + 24));
    case "circle": {
      const size = Math.max(84, Math.hypot(text.width, text.height) + 20);
      return centred(size, size);
    }
    case "diamond": {
      // Its sides pass by the corners of the text.
      const [width, height] = [text.width + 16, text.height + 8];
      const own = Math.max(72, 2 * height);
      return centred(Math.max(120, width / (1 - height / own)), own);
    }
    case "triangle": {
      // It is narrow at the top, so the text goes at the bottom.
      const below = 12;
      const height = Math.ceil(Math.max(96, 2 * (text.height + below)));
      const top = height - below - text.height;
      return { width: Math.ceil(Math.max(120, ((text.width + 14) * height) / top)), height, textTop: top };
    }
  }
}

/** Such as an accent with its letter, or a whole emoji. */
const letters = new Intl.Segmenter();
/** Those that take the place of two letters. */
const WIDE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3ffff}]/u;

function widthOf(text: string): number {
  if (/^[\x20-\x7e\u00a0-\u02ff]*$/.test(text)) return text.length;
  let width = 0;
  for (const { segment } of letters.segment(text)) width += WIDE.test(segment) ? 2 : 1;
  return width;
}

function wrap(text: string, { min, max, spread }: (typeof LINES)[Form]): string[] {
  const written = text.trimEnd().replaceAll("\t", "  ").split(/\r\n?|\n/).map((line) => line.trimEnd());
  const total = written.reduce((sum, line) => sum + widthOf(line), 0);
  // The words, or the lines that the author broke, stay whole if they fit.
  const longest = Math.max(...(written.length > 1 ? written : written[0]!.split(/\s+/)).map(widthOf));
  const limit = Math.min(max, Math.max(min, longest, Math.ceil(Math.sqrt(total * spread))));
  return written.flatMap((line) => wrapLine(line, limit));
}

function wrapLine(line: string, limit: number): string[] {
  const lines: string[] = [];
  let current = "";
  let width = 0;
  for (const word of line.match(/\s*\S+/g) ?? [""]) {
    const wordWidth = widthOf(word);
    if (width + wordWidth <= limit) {
      current += word;
      width += wordWidth;
      continue;
    }
    if (current.trim()) lines.push(current);
    current = "";
    width = 0;
    // One that is longer than a line goes on in the next ones.
    for (const { segment } of letters.segment(word.trimStart())) {
      const own = widthOf(segment);
      if (width + own > limit) {
        lines.push(current);
        current = "";
        width = 0;
      }
      current += segment;
      width += own;
    }
  }
  return [...lines, current];
}

/** A place in the outline where an arrow can end, and the way out of the shape there. */
export interface Port extends Point {
  side: "left" | "right" | "top" | "bottom";
}

/** The middle of each side, from the corner of the shape. In a triangle, the left and right ones are slanted. */
export function portsOf(form: Form, { width: w, height: h }: { width: number; height: number }): Port[] {
  const inset = form === "triangle" ? w / 4 : 0;
  return [
    { side: "bottom", x: w / 2, y: h },
    { side: "right", x: w - inset, y: h / 2 },
    { side: "left", x: inset, y: h / 2 },
    { side: "top", x: w / 2, y: 0 },
  ];
}

/** The port where the author drags a new flow from. */
export function linkPortOf(form: Form, size: { width: number; height: number }): Port {
  return portsOf(form, size).find(({ side }) => side === "right")!;
}

/** Where a flow touches an element or an item: the box of the element, and how far down the touch is. */
export interface ShapeAnchor {
  box: Box;
  middle: number;
}

/** The places that the author saved, with the size that the text asks for. */
export function savedPlacesOf(diagram: Diagram): Map<string, Box> {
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
 * Where each generic shape is. Those that the author did not place follow the arrows: the steps of one logic
 * are arranged together, beside the element that they start at. They go around everything that has a place already, so that
 * they never move an element and another one at the end moves none of them.
 *
 * `placed` has the shapes with a place. `anchors` has, for each element and item, where a flow touches it. `room` has
 * the boxes and frames that already have a place, with those shapes among them.
 */
export function placesOfShapes(
  diagram: Diagram,
  placed: Map<string, Box>,
  anchors: Map<string, ShapeAnchor>,
  room: Room,
): Map<string, Box> {
  const places = new Map(placed);
  const { shapes = [] } = diagram;
  if (places.size === shapes.length) return places;
  const blocks = stepBlocksOf(shapes.filter(({ id }) => !places.has(id)), diagram.flows, layoutOf);
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const blockOf = new Map(blocks.flatMap(({ id, steps }) => [...steps.keys()].map((step) => [step, id] as const)));
  const flows = (diagram.flows ?? []).map(({ from, to }) => ({ from: blockOf.get(from) ?? from, to: blockOf.get(to) ?? to }));
  /** On which side of its element a row of steps is. The branches open to that side. */
  const sides = new Map<string, "left" | "right">();
  const put = ({ id, project }: StepBlock, box: Box, side: "left" | "right" = "right") => {
    places.set(id, box);
    room.add(box, project);
    sides.set(id, side);
  };
  const projects = new Map(membersIn(diagram).map((member) => [member.id, member.project]));
  for (const { id, project, items = [] } of diagram.elements.filter(isSystem)) {
    for (const item of items) projects.set(item.id, project);
  }
  /** What follows something of another project goes to its own frame, if that has a place, and not beside it. */
  const goesToItsFrame = ({ project }: StepBlock, near: string) =>
    project !== projects.get(near) && room.frameOf(project) !== undefined;
  const putBeside = (shape: StepBlock, id: string, { box, middle }: ShapeAnchor) => {
    const { width, height, project, firstHeight } = shape;
    if (goesToItsFrame(shape, id)) return put(shape, { ...room.inside(project!, { width, height }), width, height });
    const y = box.y + middle - firstHeight / 2;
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
  const putNear = (shape: StepBlock, id: string, isBefore: boolean) => {
    const near = places.get(id)!;
    const { width, height } = shape;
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
  const follow = (shape: StepBlock, links: Map<string, string[]>): boolean => {
    const id = links.get(shape.id)?.find(isPlaced);
    if (id === undefined) return false;
    const anchor = anchors.get(id);
    if (anchor) putBeside(shape, id, anchor);
    else putNear(shape, id, links === leaving);
    return true;
  };
  /** Places all those that can be reached from what has a place, always in the order of the file. */
  const placeLinked = (wanted: StepBlock[]) => {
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
  let loose = blocks.filter(({ id }) => !linked.has(id));
  while (loose.length > 0) {
    const start = loose.find(({ id }) => !arriving.has(id)) ?? loose[0]!;
    const { width, height, project } = start;
    const isInFrame = project !== undefined && room.frameOf(project);
    const place = isInFrame ? room.inside(project, { width, height }) : room.clear({ ...row, width, height }, "right", project);
    put(start, { ...place, width, height });
    loose = placeLinked(loose.filter((shape) => shape !== start));
  }
  placeLinked(blocks.filter(({ id }) => linked.has(id)));
  for (const { id, steps } of blocks) {
    const { x, y } = places.get(id)!;
    for (const [step, box] of steps) places.set(step, { ...box, x: x + box.x, y: y + box.y });
  }
  return places;
}

function below(boxes: Box[]): number {
  return boxes.length > 0 ? Math.max(...boxes.map(({ y, height }) => y + height)) + ROW_GAP : 0;
}
