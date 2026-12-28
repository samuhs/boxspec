import {
  append,
  elementStatus,
  endId,
  endName,
  flowEndName,
  isContract,
  isExperimentType,
  isShape,
  isSystem,
  itemStatus,
  nameAmong,
  nameOfId,
  projectName,
  resolveFlows,
  resolveRelations,
  styleOf,
  valueOf,
  VERDICTS,
  type Diagram,
  type End,
  type FlowEnd,
  type GenericShape,
  type Item,
  type ResolvedFlow,
  type ResolvedRelation,
  type DiagramElement,
  type ExperimentBox,
  type SharedResource,
  type System,
  type Verdict,
} from "../core/index.js";
import { arrowPath, clearBow, textPlace, type ArrowPath, type Route } from "./arrow-path.js";
import { linesOf, type ArrowLine, type Written } from "./arrow-lines.js";
import { labelScaleOf } from "./label-scale.js";
import { between, middleOf, overlaps, type Box } from "./box.js";
import { flowPath, lineFlow, type FlowEndPlace, type FlowPath } from "./flow-path.js";
import { layoutOf, layoutOfCriterion, linkPortOf, portsOf, type Port, type ShapeLayout } from "./generic-shape.js";
import { outcomeOf, type Move, type Outcome } from "./intent.js";
import {
  ENDS,
  HEADING_MIDDLE,
  isCollapsed,
  itemBox,
  laneOffset,
  lanesIn,
  shownEnd,
  shownRelations,
  touchOf,
  type ElementBox,
  type Places,
} from "./placement.js";

/** All that is drawn, and where. Of the style of a part, only what another one takes from it is here. */
interface Picture {
  frames: PictureFrame[];
  /** Each system comes right before its items. */
  boxes: PictureBox[];
  arrows: PictureArrow[];
  /** The project that the box in the hand would go to. */
  joined: string | undefined;
}

/** What a screen reader says of anything that is drawn. */
interface Spoken {
  id: string;
  /** Its name, with what else the author sees of it. */
  spokenName: string;
}

interface SpokenBox extends Spoken {
  /** What it is, in a few words. */
  role: string;
  /** Of an item, from the corner of its system. */
  box: Box;
}

/** The frame of a project. */
interface PictureFrame extends SpokenBox {
  name: string;
}

export type SystemData = { system: System; isClosed: boolean; tag: Tag | undefined };
export type ItemData = { item: Item; system: System };
export type ResourceData = {
  resource: SharedResource | ExperimentBox;
  owner: string | undefined;
  tag: Tag | undefined;
  /** Missing branch verdicts, as the tooltip of the ink mark. */
  missing?: string | undefined;
  /** Whether this box has two arrows with the same verdict. */
  duplicate?: boolean | undefined;
  /** Of a decision criterion: the lines that fit in the diamond. */
  layout?: Pick<ShapeLayout, "lines" | "textTop">;
};
export type ShapeData = {
  shape: GenericShape;
  tag: Tag | undefined;
  layout: ShapeLayout;
  /** Where the author drags a new flow from. */
  link: Port;
};

type PictureBox = SpokenBox &
  (
    | { type: "system"; data: SystemData }
    | { type: "item"; data: ItemData }
    | { type: "resource"; data: ResourceData }
    | { type: "shape"; data: ShapeData }
  );

/** What a box says about its project. */
export interface Tag {
  text: string;
  /** The one that the author gave to the frame of the project. */
  color?: string | undefined;
  /** It is over a frame, but in no project, and must not look as if it was. */
  isOutside: boolean;
}

/** Where an arrow touches a box: the one of the system, for an item of a collapsed one. */
interface ArrowEnd extends Port {
  id: string;
  isShape: boolean;
}

export type PictureArrow = Spoken & {
  from: ArrowEnd;
  to: ArrowEnd;
  /** What is written on it, as much as fits, and where: from 0, at the start, to 1. */
  text: string;
  textAt: number;
} & (
    | {
        type: "relation";
        route: Route;
        /** Whether it stays inside one system. */
        isInside: boolean;
        /** Of the system that its ends in items pass over. */
        fill: string | undefined;
        verdict?: Verdict | undefined;
        duplicate?: boolean | undefined;
      }
    | { type: "flow"; path: FlowPath; /** All of its text. */ label: string | undefined }
  );

/** The most letters on a flow. The rest shows when the mouse is over it, and in its field. */
const MAX_LABEL = 36;

/** What is drawn while the author has a box or a frame in the hand, or nothing. */
export function pictureOf(diagram: Diagram, move?: Move, zoom = 1): Picture {
  const outcome = outcomeOf(diagram, move);
  const { places, projects, joined } = outcome;
  const tags = tagsOf(diagram, outcome);
  const rest = move && outcomeOf(diagram);
  const lines = linesOf(diagram, places, writtenIn(diagram, places, tags), rest && { places: rest.places, ...writtenIn(diagram, rest.places, tagsOf(diagram, rest)) });
  const write = writer(diagram, places, tags, labelScaleOf(zoom), lines);
  return {
    frames: framesOf(diagram, places, [...projects.values()]),
    boxes: boxesOf(diagram, places, tags),
    // The texts of the relations take their places first, and those of the flows go around them.
    arrows: [...relationArrows(diagram, places, lines, write), ...flowArrows(diagram, places, lines, write)],
    joined,
  };
}

/** What each box says about its project. */
function tagsOf(diagram: Diagram, { projects, strays }: Outcome): Map<string, Tag | undefined> {
  return new Map(
    [...projects].map(([id, project]): [string, Tag | undefined] => {
      const text = projectName(diagram, { project });
      if (text !== undefined) {
        const { lineColor, fillColor } = styleOf(diagram, project!);
        return [id, { text, color: lineColor ?? fillColor, isOutside: false }];
      }
      return [id, strays.has(id) ? { text: "no project", isOutside: true } : undefined];
    }),
  );
}

function writtenIn(diagram: Diagram, places: Places, tags: Map<string, Tag | undefined>): Written {
  return { tagged: new Set([...tags].flatMap(([id, tag]) => (tag ? [id] : []))), names: namesOfFrames(diagram, places) };
}

/** What the name of each project takes in the corner of its frame. */
function namesOfFrames(diagram: Diagram, { frames }: Places): Box[] {
  return (diagram.projects ?? []).map(({ id, name }) => {
    const { x, y, width } = frames.get(id)!;
    return { x, y, width: Math.min(width, name.length * 9 + 60), height: 40 };
  });
}

/** `members` has the project of each box, if any. */
function framesOf(diagram: Diagram, { frames }: Places, members: (string | undefined)[]): PictureFrame[] {
  return (diagram.projects ?? []).map((project) => {
    const name = nameAmong(diagram.projects!, project);
    const amount = members.filter((id) => id === project.id).length;
    return {
      id: project.id,
      name,
      spokenName: `Project ${name}, ${amount === 0 ? "empty" : amount === 1 ? "1 box" : `${amount} boxes`}`,
      role: "project",
      box: frames.get(project.id)!,
    };
  });
}

function boxesOf(diagram: Diagram, { elements, shapes }: Places, tags: Map<string, Tag | undefined>): PictureBox[] {
  const inProject = (tag: Tag | undefined) => (tag ? `, ${tag.isOutside ? "in no project" : `project ${tag.text}`}` : "");
  return [
    ...diagram.elements.flatMap((element): PictureBox[] => {
      const { id, name } = element;
      const box = elements.get(id)!;
      const tag = tags.get(id);
      const status = elementStatus(element);
      if (!isSystem(element)) {
        const owner =
          "owner" in element
            ? element.type === "table"
              ? nameOfId(diagram, element.owner)
              : diagram.elements.find((other) => other.id === element.owner)?.name
            : undefined;
        const experiment = isExperimentType(element.type);
        const role = experiment ? (element.type === "decisionCriterion" ? "decision criterion" : element.type) : `shared ${element.type}`;
        const spokenName = experiment
          ? `${SHAPE_OF[element.type as keyof typeof SHAPE_OF]} ${name}, ${status}${inProject(tag)}`
          : `${capitalize(role)} ${name}, ${status}${inProject(tag)}`;
        const missing = missingOf(diagram, element);
        const duplicate = duplicatesOf(diagram).boxes.has(id);
        const layout = element.type === "decisionCriterion" ? layoutOfCriterion(element.rule) : undefined;
        return [{
          id,
          type: "resource",
          data: { resource: element, owner, tag, missing, duplicate, ...(layout && { layout: { lines: layout.lines, textTop: layout.textTop } }) },
          spokenName,
          role,
          box,
        }];
      }
      const isClosed = isCollapsed(diagram, element);
      return [
        {
          id,
          type: "system",
          data: { system: element, isClosed, tag },
          spokenName: `System ${name}, ${status}${isClosed ? ", collapsed" : ""}${inProject(tag)}`,
          role: element.kind ? `${element.kind} system` : "system",
          box,
        },
        ...(isClosed ? [] : (element.items ?? [])).map((item, index): PictureBox => ({
          id: item.id,
          type: "item",
          data: { item, system: element },
          spokenName: `${capitalize(item.type)} ${item.name} of ${name}, ${itemStatus(item, element)}`,
          // Such as "worker component", because what the author wrote does not say that it is one.
          role: item.type === "component" && item.kind ? `${item.kind} component` : item.type,
          box: itemBox(index, box.itemWidth),
        })),
      ];
    }),
    ...(diagram.shapes ?? []).map((shape): PictureBox => {
      const tag = tags.get(shape.id);
      const box = shapes.get(shape.id)!;
      const layout = layoutOf(shape);
      return {
        id: shape.id,
        type: "shape",
        data: { shape, tag, layout, link: linkPortOf(shape.shape, box) },
        spokenName: `${capitalize(shape.shape)} ${shape.text.trim().replace(/\s+/g, " ")}${inProject(tag)}`,
        role: shape.shape,
        box,
      };
    }),
  ];
}

type Write = (path: ArrowPath, text: string) => Pick<PictureArrow, "text" | "textAt">;

/** Finds the place of each text, where it covers no box, no name, no tag and no text that was written before. */
function writer(
  diagram: Diagram,
  places: Places,
  tags: Map<string, Tag | undefined>,
  scale: number,
  lines: Map<string, ArrowLine>,
): Write {
  const boxes = [...places.elements, ...places.shapes];
  const taken: Box[] = [
    ...boxes.map(([, box]) => box),
    ...namesOfFrames(diagram, places),
    ...boxes.flatMap(([id, { x, y, width, height }]) => {
      const text = tags.get(id)?.text;
      return text === undefined ? [] : [{ x, y: y + height, width: Math.min(width, text.length * 7), height: 24 }];
    }),
  ];
  // A straight arrow goes over anything, so the box around it says nothing. Those in elbow have thin ones.
  const stretches = [...lines.values()].flatMap(({ points }) => points.slice(1).map((point, index) => [points[index]!, point] as const));
  const thin = stretches.filter(([one, other]) => one.x === other.x || one.y === other.y).map(([one, other]) => between(one, other));
  return (path, text) => {
    const { progress, box } = textPlace(path, text, taken, scale, path.points && thin);
    if (text) taken.push(box);
    return { text, textAt: progress };
  };
}

function relationArrows(diagram: Diagram, { elements }: Places, lines: Map<string, ArrowLine>, write: Write): PictureArrow[] {
  const relations = shownRelations(diagram);
  const lanes = new Map(diagram.elements.flatMap((element) => [...lanesIn(element, relations)]));
  const bows = bowsOf(relations, ({ from, to }) => [endId(from), endId(to)], 32);
  let around = 0;
  // With the items of a collapsed system, which the drawing leaves out.
  const names = new Map(
    resolveRelations(diagram).map(({ details, from, to }) => [
      details.id,
      `Relation from ${endName(from)} to ${endName(to)}`,
    ]),
  );
  return relations.map((relation) => {
    const { details, from, to } = relation;
    const source = elements.get(from.element.id)!;
    const target = elements.get(to.element.id)!;
    const goesRight = target.x >= source.x + source.width;
    const goesLeft = target.x + target.width <= source.x;
    const isInside = !isContract(relation);
    const line = lines.get(details.id);
    const start = line?.from ?? portOf(from, source, goesLeft ? "left" : "right", "leave");
    const end = line?.to ?? portOf(to, target, goesRight ? "left" : "right", "arrive");

    let route: Route;
    if (line) route = { kind: "line", points: line.points };
    else if (isInside) route = { kind: "around", turn: laneOffset(lanes.get(details.id)!) };
    else if (goesRight || goesLeft) {
      const others = [...elements.values()].filter((box) => box !== source && box !== target);
      route = { kind: "across", bow: clearBow(start, end, bows.get(relation)!, others) };
    } else {
      // One box above the other: round the right side of both.
      const edge = Math.max(source.x + source.width, target.x + target.width);
      route = { kind: "around", turn: edge - Math.max(start.x, end.x) + 24 + around++ * 10 };
    }

    const fillAt = ({ element }: End) => (isSystem(element) ? styleOf(diagram, element.id).fillColor : undefined);
    const duplicate = duplicatesOf(diagram).arrows.has(details.id);
    return {
      id: details.id,
      type: "relation",
      spokenName: names.get(details.id)!,
      from: { id: endId(from), isShape: false, ...start },
      to: { id: endId(to), isShape: false, ...end },
      route,
      isInside,
      fill: fillAt(from) ?? fillAt(to),
      ...(details.verdict && { verdict: details.verdict }),
      ...(duplicate && { duplicate }),
      ...write(arrowPath(start, end, route), details.verdict || !isInside ? describe(relation) : ""),
    };
  });
}

function describe({ details }: ResolvedRelation): string {
  if (details.verdict) return details.condition ? `${details.verdict}: ${details.condition}` : details.verdict;
  const mode = details.sync === undefined ? undefined : details.sync ? "sync" : "async";
  return [valueOf(details.protocol), mode].filter(Boolean).join(", ");
}

function flowArrows(diagram: Diagram, { elements, shapes }: Places, lines: Map<string, ArrowLine>, write: Write): PictureArrow[] {
  const all: Box[] = [...elements.values(), ...shapes.values()];
  const flows = resolveFlows(diagram);
  const bows = bowsOf(flows, ({ details: { from, to } }) => [from, to], 70);
  /** On which sides of each shape flows leave and arrive already. */
  const used = { leave: new Map<string, Set<Port["side"]>>(), arrive: new Map<string, Set<Port["side"]>>() };
  const use = (way: keyof typeof used, id: string, { side }: Port) => {
    used[way].set(id, (used[way].get(id) ?? new Set()).add(side));
  };
  const placeOf = (end: FlowEnd, way: keyof typeof used): FlowEndPlace & { holder: Box } => {
    if (isShape(end)) {
      const box = shapes.get(end.id)!;
      const ports = portsOf(end.shape, box).map((port) => ({ ...port, x: box.x + port.x, y: box.y + port.y }));
      const shared = used[way === "leave" ? "arrive" : "leave"].get(end.id) ?? new Set();
      return { ports, box, shared, holder: box };
    }
    const holder = elements.get(end.element.id)!;
    const [right, left] = [portOf(end, holder, "right", way), portOf(end, holder, "left", way)];
    const middle = right.y - ENDS[way];
    // Of an item, or of the heading of a system, where the arrows are.
    const half = middle - holder.y > HEADING_MIDDLE ? 24 : HEADING_MIDDLE;
    const box = { x: left.x, y: middle - half, width: right.x - left.x, height: 2 * half };
    // The arrows that leave an element are below those that arrive, so they share nothing.
    return { ports: [right, left], holder, shared: new Set(), box };
  };
  /** Whether the middle of the other box is over this one, which is then behind it. */
  const isBehind = (box: Box, other: Box) => overlaps(box, { ...middleOf(other), width: 1, height: 1 });
  return flows.map((flow) => {
    const { details } = flow;
    const [from, to] = [shownEnd(diagram, flow.from), shownEnd(diagram, flow.to)];
    const start = placeOf(from, "leave");
    const end = details.from === details.to ? start : placeOf(to, "arrive");
    const others = all.filter(
      (box) => box !== start.holder && box !== end.holder && !isBehind(box, start.box) && !isBehind(box, end.box),
    );
    const line = lines.get(details.id);
    const path = line ? lineFlow(line) : flowPath(start, end, bows.get(flow)!, others);
    use("leave", details.from, path.from);
    use("arrive", details.to, path.to);
    const letters = [...(details.label ?? "").trim()];
    const text = letters.length > MAX_LABEL ? `${letters.slice(0, MAX_LABEL).join("")}…` : letters.join("");
    return {
      id: details.id,
      type: "flow",
      spokenName: nameOfFlow(flow),
      from: { ...idOf(from), ...path.from },
      to: { ...idOf(to), ...path.to },
      path,
      label: details.label,
      ...write(path, text),
    };
  });
}

function nameOfFlow({ details: { label }, from, to }: ResolvedFlow): string {
  return `Flow from ${flowEndName(from)} to ${flowEndName(to)}${label ? `, ${label.trim()}` : ""}`;
}

function idOf(end: FlowEnd): Pick<ArrowEnd, "id" | "isShape"> {
  return isShape(end) ? { id: end.id, isShape: true } : { id: endId(end), isShape: false };
}

/** Where arrows leave a box, or arrive at it, on one of its sides. `holder` is the box of the element. */
function portOf(end: End, holder: ElementBox, side: "left" | "right", way: keyof typeof ENDS): Port {
  const { x, y, width, middle } = touchOf(end, holder);
  const left = holder.x + x;
  return { side, x: side === "left" ? left : left + width, y: holder.y + y + middle + ENDS[way] };
}

/** How far aside each arrow goes. Those with the same two ends spread out, so that each one can be seen and read. */
function bowsOf<Arrow>(arrows: Arrow[], endsOf: (arrow: Arrow) => string[], apart: number): Map<Arrow, number> {
  const twins = new Map<string, Arrow[]>();
  for (const arrow of arrows) append(twins, endsOf(arrow).sort().join("\n"), arrow);
  return new Map(
    [...twins.values()].flatMap((same) =>
      same.map((arrow, index) => [arrow, (index - (same.length - 1) / 2) * apart] as const),
    ),
  );
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}

const SHAPE_OF = {
  hypothesis: "Hypothesis",
  premises: "Premises",
  data: "Data",
  baseline: "Baseline",
  variant: "Variant",
  metric: "Metric",
  protocol: "Protocol",
  decisionCriterion: "Decision criterion",
  result: "Result",
} as const;

function resultIsFilled(box: ExperimentBox): boolean {
  return box.type === "result" && (box.value !== undefined || box.interval !== undefined || box.verdict !== undefined);
}

function missingOf(diagram: Diagram, element: DiagramElement): string | undefined {
  if (element.type !== "decisionCriterion" && !(element.type === "result" && resultIsFilled(element))) return undefined;
  const present = new Set(
    (diagram.relations ?? []).filter((relation) => relation.from === element.id && relation.verdict).map((relation) => relation.verdict),
  );
  const missing = VERDICTS.filter((verdict) => !present.has(verdict));
  return missing.length > 0 ? `falta: ${missing.join(", ")}` : undefined;
}

const duplicateCache = new WeakMap<Diagram, { boxes: Set<string>; arrows: Set<string> }>();

function duplicatesOf(diagram: Diagram): { boxes: Set<string>; arrows: Set<string> } {
  const known = duplicateCache.get(diagram);
  if (known) return known;
  const seen = new Map<string, string>();
  const boxes = new Set<string>();
  const arrows = new Set<string>();
  for (const relation of diagram.relations ?? []) {
    if (!relation.verdict) continue;
    const key = `${relation.from}:${relation.verdict}`;
    const first = seen.get(key);
    if (first) {
      boxes.add(relation.from);
      arrows.add(first);
      arrows.add(relation.id);
    } else {
      seen.set(key, relation.id);
    }
  }
  const found = { boxes, arrows };
  duplicateCache.set(diagram, found);
  return found;
}
