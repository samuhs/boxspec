import {
  Background,
  BackgroundVariant,
  Handle,
  Position,
  ReactFlow,
  useEdge,
  useInternalNode,
  type Edge,
  type EdgeTypes,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  append,
  elementStatus,
  endName,
  flowEndName,
  isContract,
  isShape,
  isSystem,
  itemStatus,
  nameAmong,
  projectName,
  resolveFlows,
  resolveRelations,
  styleOf,
  valueOf,
  type Diagram,
  type End,
  type FlowEnd,
  type GenericShape,
  type Item,
  type ResolvedFlow,
  type ResolvedRelation,
  type SharedResource,
  type Status,
  type System,
} from "../core/index.js";
import type { ArrowLook } from "./arrow-line.js";
import { arrowPath, clearBow, overlaps, textPlace, type Point, type Route } from "./arrow-path.js";
import { boxesUnder } from "./box-under.js";
import { frameAt, membersIn, middleOf } from "./frame-box.js";
import { outcomeOf, type Change, type Outcome } from "./frames.js";
import { FlowArrow, type FlowData } from "./flow-arrow.js";
import { flowPath, type FlowEndPlace } from "./flow-path.js";
import { arrowPaint, boxPaint, lineOver } from "./paint.js";
import { layoutOf, portsOf, type Port } from "./generic-shape.js";
import { ProjectFrame, Resizing, type ProjectNode } from "./project-frame.js";
import { RelationArrow, type Arrow } from "./relation-arrow.js";
import {
  HEADING_MIDDLE,
  isCollapsed,
  itemBox,
  laneOffset,
  lanesIn,
  placeAll,
  shownRelations,
  type Box,
  type ElementBox,
  type Places,
} from "./placement.js";
import { Outline, SHAPE_NAMES, ShapeIcon, shapeOf, type ShapeId } from "./shapes.js";
import type { MouseMode } from "./toolbar.js";
import { fitOptions, isInFreeArea, useView } from "./view.js";
import { ZOOM } from "./zoom.js";

/** The colors and lines that the author chose, for the style sheet. */
interface Look {
  paint: CSSProperties | undefined;
  /** Whether it can be over the fill of another box. What shows that it is selected must be seen there too. */
  isOverFill: boolean;
}

type SystemNode = Node<{ system: System; isClosed: boolean; tag: Tag | undefined; look: Look }, "system">;
type ItemNode = Node<{ item: Item; system: System; look: Look }, "item">;
type ResourceNode = Node<
  { resource: SharedResource; owner: string | undefined; tag: Tag | undefined; look: Look },
  "resource"
>;
type ShapeNode = Node<{ shape: GenericShape; tag: Tag | undefined; look: Look }, "shape">;

/** What a box says about its project. */
interface Tag {
  text: string;
  /** The one that the author gave to the frame of the project. */
  color?: string | undefined;
  /** It is over a frame, but in no project, and must not look as if it was. */
  isOutside: boolean;
}

const nodeTypes: NodeTypes = { system: SystemFrame, item: ItemBox, resource: ResourceBox, shape: ShapeBox, project: ProjectFrame };
/** Arrows leave a little below where they arrive, so that two opposite ones stay apart. */
const ENDS = { arrive: -6, leave: 6 };
/** Generic shapes and their arrows are drawn over the systems, because they can be anywhere. */
const OVER = { flow: 10, shape: 20 };
/** The frames of the projects are under everything, the arrows too. */
const UNDER = -1;

const edgeTypes: EdgeTypes = { relation: RelationArrow, flow: FlowArrow };

export interface Created {
  id: string;
  /** Whether the keyboard goes to it. */
  takesFocus?: boolean;
}

interface Props {
  diagram: Diagram;
  /** The id of a box, a generic shape or an arrow. */
  selected: string | undefined;
  /** The last box or arrow that the author created. It is brought into view if it is outside. */
  created: Created | undefined;
  canChange: boolean;
  mode: MouseMode;
  /** While two boxes are being linked, the box where the new relation starts. */
  linkOrigin: string | undefined;
  /** The system or project that a shape from the palette is over. */
  dropTarget: string | undefined;
  /** A click on a box, on an arrow or on nothing. */
  onSelect: (id: string | undefined) => void;
  /** A box or a frame got another place or, a frame, another size. */
  onChange: (change: Change) => void;
  /** A line was dragged from one box to another. */
  onLink: (from: string, to: string) => void;
}

export function Drawing(props: Props) {
  const { diagram, selected, created, canChange, mode, linkOrigin, dropTarget, onSelect, onChange, onLink } = props;
  const [change, setChange] = useState<Change>();
  const relations = useMemo(() => shownRelations(diagram), [diagram]);
  const places = useMemo(() => placeAll(diagram, relations), [diagram, relations]);
  const { nodes, edges, joined } = useMemo(
    () => draw(diagram, relations, places, change),
    [diagram, relations, places, change],
  );
  /** The box where the line that is being dragged starts. */
  const [origin, setOrigin] = useState<string>();
  const shown = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        selected: node.id === selected,
        className: [
          origin && canDrop(diagram, origin, node.id) && "can-drop",
          (node.id === dropTarget || node.id === joined) && "drop-target",
          node.id === linkOrigin && "link-origin",
        ]
          .filter(Boolean)
          .join(" "),
      })),
    [diagram, nodes, selected, origin, dropTarget, linkOrigin, joined],
  );
  const shownEdges = useMemo(() => edges.map((edge) => ({ ...edge, selected: edge.id === selected })), [edges, selected]);

  const end = (last: Change) => {
    setChange(undefined);
    onChange(last);
  };
  // Always the same, because React Flow starts a drag with a finger again when it gets another one.
  const lastEnd = useRef(end);
  useEffect(() => void (lastEnd.current = end));
  const resizing = useMemo(
    () => ({
      onResize: (id: string, { x, y, ...size }: Box) => setChange({ id, position: { x, y }, size }),
      onEnd: (id: string, { x, y, ...size }: Box) => lastEnd.current({ id, position: { x, y }, size }),
    }),
    [],
  );

  // The panels are on the page only after this is drawn, and they say how much is left for it.
  const [firstFit, setFirstFit] = useState<FitViewOptions>();
  useLayoutEffect(() => setFirstFit(fitOptions()), []);
  const [wasEmpty] = useState(nodes.length === 0);
  if (!firstFit) return null;

  const canMove = canChange && mode === "select";
  return (
    <Resizing value={canMove ? resizing : undefined}>
      <ReactFlow
        nodes={shown}
        edges={shownEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        className={mode}
        nodesDraggable={canMove}
        onNodeDrag={(_, { id, position }) => setChange({ id, position })}
        onNodeDragStop={(_, { id, position }) => end({ id, position })}
        nodesConnectable={canChange && (mode === "select" || mode === "link")}
        connectOnClick={false}
        connectionRadius={0} // The line can be dropped anywhere in a box, and not only near its border.
        onConnectStart={(_, { nodeId }) => setOrigin(nodeId ?? undefined)}
        onConnectEnd={(event, { fromNode }) => {
          setOrigin(undefined);
          const target = boxesUnder(pointOf(event))?.[0];
          if (fromNode && target && canDrop(diagram, fromNode.id, target)) onLink(fromNode.id, target);
        }}
        onNodeClick={(_, { id }) => mode !== "pan" && onSelect(id)}
        onEdgeClick={(_, { id }) => mode !== "pan" && onSelect(id)}
        onPaneClick={() => mode !== "pan" && onSelect(undefined)}
        autoPanOnConnect={false} // Another box would come under the mouse, and the line would end there.
        autoPanOnNodeFocus={false} // The page does it, because only it knows what the panels cover.
        elevateNodesOnSelect={false} // It would also raise the arrows of the box, over what is written on them.
        elevateEdgesOnSelect={false} // It would cover what is written on them.
        deleteKeyCode={null}
        selectionKeyCode={null}
        panActivationKeyCode={null}
        panOnScroll
        minZoom={ZOOM.min}
        maxZoom={ZOOM.max}
        fitView={!wasEmpty} // Otherwise the first box would jump away from where it was dropped.
        fitViewOptions={firstFit}
        attributionPosition="bottom-center"
        ariaLabelConfig={{
          "node.a11yDescription.default": "Enter goes to the quick text, where -> links a box to another one, F4 goes to the fields, F2 renames, Delete removes, and Space collapses or expands a system.",
          "edge.a11yDescription.default": "F4 goes to the fields, and Delete removes the relation or flow.",
        }}
      >
        <Background id="fine" className="fine" variant={BackgroundVariant.Lines} gap={20} />
        <Background id="wide" variant={BackgroundVariant.Lines} gap={100} />
        <KeepInView created={created} />
      </ReactFlow>
    </Resizing>
  );
}

/**
 * An item is not linked to its own system this way, because that is where the line passes on its way out.
 * The quick text can do it. A project is not an end of an arrow.
 */
function canDrop(diagram: Diagram, from: string, to: string): boolean {
  const system = diagram.elements.filter(isSystem).find(({ items }) => items?.some(({ id }) => id === from));
  return to !== from && to !== system?.id && !diagram.projects?.some(({ id }) => id === to);
}

/** Where the mouse, or a finger, was released. */
function pointOf(event: MouseEvent | TouchEvent): Point {
  const { clientX, clientY } = "changedTouches" in event ? event.changedTouches[0]! : event;
  return { x: clientX, y: clientY };
}

/** Shows the whole drawing when a new box or arrow is not all in the part that the author sees. */
function KeepInView({ created }: Pick<Props, "created">) {
  const { fit } = useView();
  const id = created?.id ?? "";
  const [node, edge] = [useInternalNode(id), useEdge(id)];
  const isDrawn = node !== undefined || edge !== undefined;
  const last = useRef<Props["created"]>(undefined);
  useEffect(() => {
    // Once for each one: after that, the author decides what to see.
    if (!created || !isDrawn || last.current === created) return;
    const show = () => {
      last.current = created;
      const drawn = document.querySelector<HTMLElement | SVGElement>(
        `:is(.react-flow__node, .react-flow__edge)[data-id="${CSS.escape(created.id)}"]`,
      );
      if (!drawn) return;
      if (created.takesFocus) drawn.focus();
      if (!isInFreeArea(drawn.getBoundingClientRect())) fit();
    };
    // The panels and the open decisions may cover more now, and the page only knows it after the next frame.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(show)));
    return () => cancelAnimationFrame(frame);
  }, [created, isDrawn, fit]);
  return null;
}

/** `joined` is the project that the box being moved would go to. */
function draw(
  diagram: Diagram,
  relations: ResolvedRelation[],
  saved: Places,
  change: Change | undefined,
): { nodes: Node[]; edges: Edge[]; joined: string | undefined } {
  const still: Outcome = { places: saved, moves: new Map() };
  const { places, moves } = change ? outcomeOf(diagram, saved, change) : still;
  const { elements: boxes, shapes: shapeBoxes, frames } = places;
  const members = membersIn(diagram).map(({ id, project }) => ({ id, project: moves.has(id) ? moves.get(id) : project }));
  const tags = new Map(
    members.map(({ id, project }): [string, Tag | undefined] => {
      const name = projectName(diagram, { project });
      if (name !== undefined) {
        const { lineColor, fillColor } = styleOf(diagram, project!);
        return [id, { text: name, color: lineColor ?? fillColor, isOutside: false }];
      }
      const isOver = frameAt(frames, middleOf((boxes.get(id) ?? shapeBoxes.get(id))!)) !== undefined;
      return [id, isOver ? { text: "no project", isOutside: true } : undefined];
    }),
  );
  const inWords = (id: string) => {
    const tag = tags.get(id);
    return tag ? `, ${tag.isOutside ? "in no project" : `project ${tag.text}`}` : "";
  };
  const hasFill = [...diagram.elements, ...(diagram.shapes ?? [])].some(({ id }) => styleOf(diagram, id).fillColor);
  const nodes = diagram.elements.flatMap((element): Node[] => {
    const box = boxes.get(element.id)!;
    const tag = tags.get(element.id);
    if (isSystem(element)) return systemNodes(diagram, element, box, tag, inWords(element.id), hasFill);
    const owner = diagram.elements.find(({ id }) => id === element.owner)?.name;
    const label = `Shared ${element.type} ${element.name}, ${elementStatus(element)}${inWords(element.id)}`;
    return [
      {
        id: element.id,
        type: "resource",
        data: {
          resource: element,
          owner,
          tag,
          look: { paint: boxPaint(styleOf(diagram, element.id), elementStatus(element) === "existing"), isOverFill: hasFill },
        },
        ariaLabel: label,
        ...spoken(`shared ${element.type}`),
        ...place(box),
      },
    ];
  });
  nodes.push(
    ...(diagram.shapes ?? []).map((shape) =>
      shapeNode(shape, shapeBoxes.get(shape.id)!, tags.get(shape.id), inWords(shape.id), {
        paint: boxPaint(styleOf(diagram, shape.id)),
        isOverFill: hasFill,
      }),
    ),
  );
  const projects = (diagram.projects ?? []).map((project): ProjectNode => {
    const name = nameAmong(diagram.projects!, project);
    const amount = members.filter((member) => member.project === project.id).length;
    return {
      id: project.id,
      type: "project",
      data: { name, paint: boxPaint(styleOf(diagram, project.id)) },
      ariaLabel: `Project ${name}, ${amount === 0 ? "empty" : amount === 1 ? "1 box" : `${amount} boxes`}`,
      ...spoken("project"),
      ...place(frames.get(project.id)!),
      zIndex: UNDER,
      style: { pointerEvents: "none" },
    };
  });
  const names = (diagram.projects ?? []).map(({ id, name }) => {
    const { x, y, width } = frames.get(id)!;
    return { x, y, width: Math.min(width, name.length * 9 + 60), height: 40 };
  });
  const tagged = [...boxes, ...shapeBoxes].flatMap(([id, { x, y, width, height }]) => {
    const text = tags.get(id)?.text;
    return text === undefined ? [] : [{ x, y: y + height, width: Math.min(width, text.length * 7), height: 24 }];
  });
  const taken: Box[] = [...boxes.values(), ...shapeBoxes.values(), ...names, ...tagged];
  const relationArrows = arrows(diagram, relations, boxes, taken);
  return {
    // First, so that Tab goes to a project before what is in it.
    nodes: [...projects, ...nodes],
    edges: [...relationArrows, ...flowArrows(diagram, boxes, shapeBoxes, taken, hasFill)],
    joined: change && moves.get(change.id),
  };
}

function shapeNode(shape: GenericShape, box: Box, tag: Tag | undefined, inProject: string, look: Look): ShapeNode {
  const name = SHAPE_NAMES[shape.shape];
  return {
    id: shape.id,
    type: "shape",
    data: { shape, tag, look },
    ariaLabel: `${name} ${inOneLine(shape.text)}${inProject}`,
    ...spoken(name.toLowerCase()),
    ...place(box),
    zIndex: OVER.shape,
    // Only what is inside its outline is the shape. Beside a circle, the mouse is at what is behind it.
    style: { pointerEvents: "none" },
  };
}

function inOneLine(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function systemNodes(
  diagram: Diagram,
  system: System,
  box: ElementBox,
  tag: Tag | undefined,
  inProject: string,
  hasFill: boolean,
): (SystemNode | ItemNode)[] {
  const isClosed = isCollapsed(diagram, system);
  const style = styleOf(diagram, system.id);
  return [
    {
      id: system.id,
      type: "system",
      data: {
        system,
        isClosed,
        tag,
        look: { paint: boxPaint(style, elementStatus(system) === "existing"), isOverFill: hasFill },
      },
      ariaLabel: `System ${system.name}, ${elementStatus(system)}${isClosed ? ", collapsed" : ""}${inProject}`,
      ...spoken(system.kind ? `${system.kind} system` : "system"),
      ...place(box),
    },
    ...(isClosed ? [] : (system.items ?? [])).map((item, index): ItemNode => ({
      id: item.id,
      type: "item",
      parentId: system.id,
      draggable: false,
      data: {
        item,
        system,
        look: { paint: boxPaint(styleOf(diagram, item.id)), isOverFill: hasFill },
      },
      ariaLabel: `${capitalize(item.type)} ${item.name} of ${system.name}, ${itemStatus(item, system)}`,
      ...spoken(itemLabel(item)),
      ...place(itemBox(index, box.itemWidth)),
    })),
  ];
}

/** What a screen reader says that the box is, after its name. */
function spoken(what: string) {
  return { domAttributes: { "aria-roledescription": what } };
}

function place({ x, y, width, height }: Box) {
  // "measured" keeps React Flow from forgetting where the arrows end each time that a box changes.
  return { position: { x, y }, width, height, measured: { width, height } };
}

/** `taken` is where no text can go. What is written on the arrows goes there too. */
function arrows(
  diagram: Diagram,
  relations: ResolvedRelation[],
  boxes: Map<string, ElementBox>,
  taken: Box[],
): Edge<Arrow>[] {
  const lanes = new Map(diagram.elements.flatMap((element) => [...lanesIn(element, relations)]));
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
    const source = boxes.get(from.element.id)!;
    const target = boxes.get(to.element.id)!;
    const goesRight = target.x >= source.x + source.width;
    const goesLeft = target.x + target.width <= source.x;
    const isInside = !isContract(relation);
    const start = endPoint(from, source, goesLeft ? "left" : "right", ENDS.leave);
    const end = endPoint(to, target, goesRight ? "left" : "right", ENDS.arrive);

    let route: Route;
    if (isInside) route = { kind: "around", turn: laneOffset(lanes.get(details.id)!) };
    else if (goesRight || goesLeft) {
      const others = [...boxes.values()].filter((box) => box !== source && box !== target);
      route = { kind: "across", bow: clearBow(start, end, bowOf(relation, relations), others) };
    } else {
      // One box above the other: round the right side of both.
      const edge = Math.max(source.x + source.width, target.x + target.width);
      route = { kind: "around", turn: edge - Math.max(start.x, end.x) + 24 + around++ * 10 };
    }

    const text = isInside ? "" : describe(relation);
    const textAt = textPlace(arrowPath(start, end, route), text, taken);
    if (text) taken.push(textAt.box);
    return {
      id: details.id,
      type: "relation",
      source: boxId(from),
      target: boxId(to),
      sourceHandle: goesLeft ? "out-left" : "out-right",
      targetHandle: goesRight ? "in-left" : "in-right",
      ariaLabel: names.get(details.id)!,
      data: { route, isInside, text, textAt: textAt.progress, ...arrowLook(diagram, details.id, relation) },
    };
  });
}

/** How a relation is drawn. Its ends in the items of a system pass over the fill of that system. */
function arrowLook(diagram: Diagram, id: string, relation: ResolvedRelation): ArrowLook {
  const fillAt = ({ element }: End) => (isSystem(element) ? styleOf(diagram, element.id).fillColor : undefined);
  const fill = fillAt(relation.from) ?? fillAt(relation.to);
  const isInside = !isContract(relation);
  return {
    ...ownLook(diagram, id, isInside ? lineOver(fill) : undefined),
    halo: fill ? (isInside ? "selected" : "always") : undefined,
  };
}

function ownLook(diagram: Diagram, id: string, over?: string): Omit<ArrowLook, "halo"> {
  const style = styleOf(diagram, id);
  return { paint: arrowPaint(style, over), lineWidth: style.lineWidth, textColor: style.textColor };
}

/** The most letters on a flow. The rest shows when the mouse is over it, and in its field. */
const MAX_LABEL = 36;

function flowArrows(
  diagram: Diagram,
  boxes: Map<string, ElementBox>,
  shapeBoxes: Map<string, Box>,
  taken: Box[],
  /** Whether any box has a fill. A flow can pass over any of them. */
  hasFill: boolean,
): Edge<FlowData>[] {
  const all: Box[] = [...boxes.values(), ...shapeBoxes.values()];
  const flows = resolveFlows(diagram);
  const endsOf = ({ details: { from, to } }: ResolvedFlow) => [from, to].sort().join("\n");
  const twins = new Map<string, ResolvedFlow[]>();
  for (const flow of flows) append(twins, endsOf(flow), flow);
  /** On which sides of each shape flows leave and arrive already. */
  const used = { leave: new Map<string, Set<Port["side"]>>(), arrive: new Map<string, Set<Port["side"]>>() };
  const use = (way: keyof typeof used, id: string, { side }: Port) => {
    used[way].set(id, (used[way].get(id) ?? new Set()).add(side));
  };
  const placeOf = (end: FlowEnd, way: keyof typeof used): FlowEndPlace & { holder: Box } => {
    if (isShape(end)) {
      const box = shapeBoxes.get(end.id)!;
      const ports = portsOf(end.shape, box).map((port) => ({ ...port, x: box.x + port.x, y: box.y + port.y }));
      const shared = used[way === "leave" ? "arrive" : "leave"].get(end.id) ?? new Set();
      return { ports, box, shared, holder: box };
    }
    const offset = ENDS[way];
    const holder = boxes.get(end.element.id)!;
    const shown = isCollapsed(diagram, end.element) ? { element: end.element } : end;
    const [right, left] = [endPoint(shown, holder, "right", offset), endPoint(shown, holder, "left", offset)];
    const ports: Port[] = [{ side: "right", ...right }, { side: "left", ...left }];
    // Of an item, or of the heading of a system, where the arrows are.
    const half = right.y - offset - holder.y > HEADING_MIDDLE ? 24 : HEADING_MIDDLE;
    // The arrows that leave an element are below those that arrive, so they share nothing.
    return { ports, holder, shared: new Set(), box: { x: left.x, y: right.y - offset - half, width: right.x - left.x, height: 2 * half } };
  };
  return flows.map((flow) => {
    const { details, from, to } = flow;
    const start = placeOf(from, "leave");
    const end = details.from === details.to ? start : placeOf(to, "arrive");
    const others = all.filter((box) => box !== start.holder && box !== end.holder && !holds(box, start.box) && !holds(box, end.box));
    const same = twins.get(endsOf(flow))!;
    const path = flowPath(start, end, (same.indexOf(flow) - (same.length - 1) / 2) * 70, others);
    use("leave", details.from, path.from);
    use("arrive", details.to, path.to);
    const letters = [...(details.label ?? "").trim()];
    const text = letters.length > MAX_LABEL ? `${letters.slice(0, MAX_LABEL).join("")}…` : letters.join("");
    const textAt = textPlace(path, text, taken);
    if (text) taken.push(textAt.box);
    return {
      id: details.id,
      type: "flow",
      source: shownId(diagram, from),
      target: shownId(diagram, to),
      sourceHandle: isShape(from) ? "out" : `out-${path.from.side}`,
      targetHandle: isShape(to) ? "in" : `in-${path.to.side}`,
      zIndex: OVER.flow,
      ariaLabel: nameOfFlow(flow),
      data: {
        path,
        text,
        label: details.label,
        textAt: textAt.progress,
        ...ownLook(diagram, details.id),
        halo: hasFill ? "always" : undefined,
      },
    };
  });
}

function nameOfFlow({ details: { label }, from, to }: ResolvedFlow): string {
  return `Flow from ${flowEndName(from)} to ${flowEndName(to)}${label ? `, ${label.trim()}` : ""}`;
}

/** The box where a flow ends in the drawing: the system, for an item of a collapsed one. */
function shownId(diagram: Diagram, end: FlowEnd): string {
  if (isShape(end)) return end.id;
  return isCollapsed(diagram, end.element) ? end.element.id : boxId(end);
}

/** Whether the middle of a box is over another one, which is then behind it. */
function holds(box: Box, { x, y, width, height }: Box): boolean {
  return overlaps(box, { x: x + width / 2, y: y + height / 2, width: 1, height: 1 });
}

function endPoint({ element, item }: End, box: ElementBox, side: "left" | "right", offset: number): Point {
  let own: Box = box;
  if (isSystem(element) && item) {
    const inside = itemBox(element.items!.indexOf(item), box.itemWidth);
    own = { ...inside, x: box.x + inside.x, y: box.y + inside.y };
  }
  const middle = isSystem(element) && !item ? HEADING_MIDDLE : own.height / 2;
  return { x: side === "left" ? own.x : own.x + own.width, y: own.y + middle + offset };
}

function boxId({ element, item }: End): string {
  return (item ?? element).id;
}

/** Relations with the same two ends spread out, so that each one can be seen and read. */
function bowOf(relation: ResolvedRelation, relations: ResolvedRelation[]): number {
  const ends = ({ from, to }: ResolvedRelation) => [boxId(from), boxId(to)].sort().join("\n");
  const same = relations.filter((other) => ends(other) === ends(relation));
  return (same.indexOf(relation) - (same.length - 1) / 2) * 32;
}

function describe({ details }: ResolvedRelation): string {
  const mode = details.sync === undefined ? undefined : details.sync ? "sync" : "async";
  return [valueOf(details.protocol), mode].filter(Boolean).join(", ");
}

function lookProps({ paint, isOverFill }: Look, classes: string) {
  return { className: `${classes}${paint ? " styled" : ""}${isOverFill ? " over-fill" : ""}`, style: paint };
}

function SystemFrame({ data: { system, isClosed, tag, look }, width = 0, height = 0 }: NodeProps<SystemNode>) {
  const shape = shapeOf(system);
  return (
    <div {...lookProps(look, `frame ${shape} ${elementStatus(system)}`)}>
      <Outline shape={shape} width={width} height={height} />
      <BoxIcon shape={shape} />
      <Heading name={system.name} status={elementStatus(system)} hidden={isClosed ? system.items!.length : 0} />
      <Summary label={system.kind} text={valueOf(system.stack)} />
      <ProjectTag tag={tag} />
      <Ends middle={`${HEADING_MIDDLE}px`} />
    </div>
  );
}

function ItemBox({ data: { item, system, look } }: NodeProps<ItemNode>) {
  const status = itemStatus(item, system);
  return (
    <div {...lookProps(look, `item ${status}`)}>
      <BoxIcon shape={shapeOf(item)} />
      <Heading name={item.name} status={status === elementStatus(system) ? undefined : status} />
      <Summary label={itemLabel(item)} text={itemSummary(item)} />
      <Ends />
    </div>
  );
}

function ResourceBox({ data: { resource, owner, tag, look }, width = 0, height = 0 }: NodeProps<ResourceNode>) {
  return (
    <div {...lookProps(look, `resource ${resource.type} ${elementStatus(resource)}`)}>
      <Outline shape={resource.type} width={width} height={height} />
      <BoxIcon shape={resource.type} />
      <Heading name={resource.name} status={elementStatus(resource)} />
      <Summary label={`shared ${resource.type}`} text={valueOf(resource.technology)} />
      <Summary text={owner && `Owner: ${owner}`} />
      <ProjectTag tag={tag} />
      <Ends />
    </div>
  );
}

/** The text is in lines that fit in the shape, and only those: the browser breaks none. */
function ShapeBox({ data: { shape, tag, look }, width = 0, height = 0 }: NodeProps<ShapeNode>) {
  const { lines, isInLines, textTop } = layoutOf(shape);
  const dot = portsOf(shape.shape, { width, height }).find(({ side }) => side === "right")!;
  return (
    <div {...lookProps(look, `generic ${shape.shape}`)}>
      <Outline shape={shape.shape} width={width} height={height} />
      <p className={`shape-text ${isInLines ? "in-lines" : ""}`} style={{ top: textTop }}>
        {lines.join("\n")}
      </p>
      <ProjectTag tag={tag} />
      <Handle id="in" type="target" isConnectable={false} position={Position.Left} />
      <Handle id="out" type="source" isConnectable={false} position={Position.Right} />
      <LinkDot style={{ left: dot.x, right: "auto", top: dot.y, translate: "-100%" }} />
    </div>
  );
}

function BoxIcon({ shape }: { shape: ShapeId }) {
  return <ShapeIcon shape={shape} label={SHAPE_NAMES[shape]} />;
}

/** `hidden` is how many items a collapsed system has. */
function Heading({ name, status, hidden = 0 }: { name: string; status: Status | undefined; hidden?: number }) {
  return (
    <p className="heading">
      <span className="name" title={name}>
        {name}
      </span>
      {hidden > 0 && <span className="hidden-items">{hidden === 1 ? "1 item" : `${hidden} items`}</span>}
      {status && <span className={`status ${status}`}>{status}</span>}
    </p>
  );
}

/** Below the box, where it covers nothing of what the box says. */
function ProjectTag({ tag }: { tag: Tag | undefined }) {
  if (!tag) return null;
  return (
    <p className={`project-tag ${tag.isOutside ? "outside" : ""}`} title={tag.isOutside ? undefined : `Project ${tag.text}`}>
      {tag.color && <span className="project-color" style={{ background: tag.color }} />}
      {tag.text}
    </p>
  );
}

/** `label` says what the box is. */
function Summary({ label, text }: { label?: string | undefined; text: string | undefined }) {
  return (
    <p className="summary" title={[label, text].filter(Boolean).join(", ")}>
      {label && <span className="kind">{label}</span>}
      {text}
    </p>
  );
}

/** Such as "worker component", because what the author wrote does not say that it is one. */
function itemLabel(item: Item): string {
  return item.type === "component" && item.kind ? `${item.kind} component` : item.type;
}

function itemSummary(item: Item): string | undefined {
  switch (item.type) {
    case "endpoint":
      return item.protocol;
    case "component":
      return item.responsibility;
    case "tool":
      return valueOf(item.description);
    case "database":
    case "queue":
      return valueOf(item.technology);
  }
}

/** Where arrows leave and arrive, on both sides, and where the author drags a new one from. */
function Ends({ middle = "50%" }: { middle?: string }) {
  const arrive = { top: `calc(${middle} + ${ENDS.arrive}px)` };
  const leave = { top: `calc(${middle} + ${ENDS.leave}px)` };
  return (
    <>
      <Handle id="in-left" type="target" isConnectable={false} position={Position.Left} style={arrive} />
      <Handle id="out-left" type="source" isConnectable={false} position={Position.Left} style={leave} />
      <Handle id="in-right" type="target" isConnectable={false} position={Position.Right} style={arrive} />
      <Handle id="out-right" type="source" isConnectable={false} position={Position.Right} style={leave} />
      <LinkDot style={{ top: middle }} />
    </>
  );
}

function LinkDot({ style }: { style: CSSProperties }) {
  return (
    <Handle
      id="link"
      className="link-dot"
      type="source"
      title="Drag to another box to link them"
      position={Position.Right}
      style={style}
    />
  );
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
