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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  elementStatus,
  endName,
  isContract,
  isSystem,
  itemStatus,
  resolveRelations,
  valueOf,
  type Diagram,
  type End,
  type Item,
  type ResolvedRelation,
  type SharedResource,
  type Status,
  type System,
} from "../core/index.js";
import { arrowPath, clearBow, textPlace, type Point, type Route } from "./arrow-path.js";
import { boxUnder } from "./box-under.js";
import { RelationArrow, type Arrow } from "./relation-arrow.js";
import {
  isCollapsed,
  itemBox,
  laneOffset,
  lanesIn,
  placeElements,
  shownRelations,
  type Box,
  type ElementBox,
} from "./placement.js";
import { Outline, SHAPE_NAMES, ShapeIcon, shapeOf, type ShapeId } from "./shapes.js";
import type { MouseMode } from "./toolbar.js";
import { fitOptions, isInFreeArea, useView } from "./view.js";
import { ZOOM } from "./zoom.js";

type SystemNode = Node<{ system: System; isClosed: boolean }, "system">;
type ItemNode = Node<{ item: Item; system: System }, "item">;
type ResourceNode = Node<{ resource: SharedResource; owner: string | undefined }, "resource">;

const nodeTypes: NodeTypes = { system: SystemFrame, item: ItemBox, resource: ResourceBox };
/** Arrows leave a little below where they arrive, so that two opposite ones stay apart. */
const ENDS = { arrive: -6, leave: 6 };
/** Those of a whole system belong to its heading, and not to the items below it. */
const HEADING_MIDDLE = 26;

const edgeTypes: EdgeTypes = { relation: RelationArrow };

/** A box on its way to another place. */
interface Moved extends Point {
  id: string;
}

export interface Created {
  id: string;
  /** Whether the keyboard goes to it. */
  takesFocus?: boolean;
}

interface Props {
  diagram: Diagram;
  /** The id of a box or an arrow. */
  selected: string | undefined;
  /** The last box or arrow that the author created. It is brought into view if it is outside. */
  created: Created | undefined;
  canChange: boolean;
  mode: MouseMode;
  /** While two boxes are being linked, the box where the new relation starts. */
  linkOrigin: string | undefined;
  /** The system that a shape from the palette is over. */
  dropTarget: string | undefined;
  /** A click on a box, on an arrow or on nothing. */
  onSelect: (id: string | undefined) => void;
  onMove: (id: string, position: Point) => void;
  /** A line was dragged from one box to another. */
  onLink: (from: string, to: string) => void;
}

export function Drawing(props: Props) {
  const { diagram, selected, created, canChange, mode, linkOrigin, dropTarget, onSelect, onMove, onLink } = props;
  const [moved, setMoved] = useState<Moved>();
  const { nodes, edges } = useMemo(() => draw(diagram, moved), [diagram, moved]);
  /** The box where the line that is being dragged starts. */
  const [origin, setOrigin] = useState<string>();
  const shown = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        selected: node.id === selected,
        className: [
          origin && canDrop(diagram, origin, node.id) && "can-drop",
          node.id === dropTarget && "drop-target",
          node.id === linkOrigin && "link-origin",
        ]
          .filter(Boolean)
          .join(" "),
      })),
    [diagram, nodes, selected, origin, dropTarget, linkOrigin],
  );
  const shownEdges = useMemo(() => edges.map((edge) => ({ ...edge, selected: edge.id === selected })), [edges, selected]);

  // The panels are on the page only after this is drawn, and they say how much is left for it.
  const [firstFit, setFirstFit] = useState<FitViewOptions>();
  useLayoutEffect(() => setFirstFit(fitOptions()), []);
  const [wasEmpty] = useState(nodes.length === 0);
  if (!firstFit) return null;

  const drop = ({ id, position }: Node) => {
    setMoved(undefined);
    onMove(id, position);
  };
  return (
    <ReactFlow
      nodes={shown}
      edges={shownEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      className={mode}
      nodesDraggable={canChange && mode === "select"}
      onNodeDrag={(_, { id, position }) => setMoved({ id, ...position })}
      onNodeDragStop={(_, node) => drop(node)}
      nodesConnectable={canChange && mode !== "pan"}
      connectOnClick={false}
      connectionRadius={0} // The line can be dropped anywhere in a box, and not only near its border.
      onConnectStart={(_, { nodeId }) => setOrigin(nodeId ?? undefined)}
      onConnectEnd={(event, { fromNode }) => {
        setOrigin(undefined);
        const target = boxUnder(pointOf(event))?.id;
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
        "node.a11yDescription.default": "Enter goes to the quick text, where -> links it to another box, F4 goes to the fields, F2 renames, Delete removes, and Space collapses or expands a system.",
        "edge.a11yDescription.default": "F4 goes to the fields, and Delete removes the relation.",
      }}
    >
      <Background id="fine" className="fine" variant={BackgroundVariant.Lines} gap={20} />
      <Background id="wide" variant={BackgroundVariant.Lines} gap={100} />
      <KeepInView created={created} />
    </ReactFlow>
  );
}

/**
 * An item is not linked to its own system this way, because that is where the line passes on its way out.
 * The quick text can do it.
 */
function canDrop(diagram: Diagram, from: string, to: string): boolean {
  const system = diagram.elements.filter(isSystem).find(({ items }) => items?.some(({ id }) => id === from));
  return to !== from && to !== system?.id;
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

function draw(diagram: Diagram, moved: Moved | undefined): { nodes: Node[]; edges: Edge<Arrow>[] } {
  const relations = shownRelations(diagram);
  const boxes = placeElements(diagram, relations);
  const movedBox = moved && boxes.get(moved.id);
  if (movedBox) boxes.set(moved.id, { ...movedBox, x: moved.x, y: moved.y });
  const nodes = diagram.elements.flatMap((element): Node[] => {
    const box = boxes.get(element.id)!;
    if (isSystem(element)) return systemNodes(element, box, isCollapsed(diagram, element));
    const owner = diagram.elements.find(({ id }) => id === element.owner)?.name;
    const label = `Shared ${element.type} ${element.name}, ${elementStatus(element)}`;
    return [
      {
        id: element.id,
        type: "resource",
        data: { resource: element, owner },
        ariaLabel: label,
        ...spoken(`shared ${element.type}`),
        ...place(box),
      },
    ];
  });
  return { nodes, edges: arrows(diagram, relations, boxes) };
}

function systemNodes(system: System, box: ElementBox, isClosed: boolean): (SystemNode | ItemNode)[] {
  return [
    {
      id: system.id,
      type: "system",
      data: { system, isClosed },
      ariaLabel: `System ${system.name}, ${elementStatus(system)}${isClosed ? ", collapsed" : ""}`,
      ...spoken(system.kind ? `${system.kind} system` : "system"),
      ...place(box),
    },
    ...(isClosed ? [] : (system.items ?? [])).map((item, index): ItemNode => ({
      id: item.id,
      type: "item",
      parentId: system.id,
      draggable: false,
      data: { item, system },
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

function arrows(diagram: Diagram, relations: ResolvedRelation[], boxes: Map<string, ElementBox>): Edge<Arrow>[] {
  const lanes = new Map(diagram.elements.flatMap((element) => [...lanesIn(element, relations)]));
  let around = 0;
  const taken: Box[] = [...boxes.values()];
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
      data: { route, isInside, text, textAt: textAt.progress },
    };
  });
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

function SystemFrame({ data: { system, isClosed }, width = 0, height = 0 }: NodeProps<SystemNode>) {
  const shape = shapeOf(system);
  return (
    <div className={`frame ${shape} ${elementStatus(system)}`}>
      <Outline shape={shape} width={width} height={height} />
      <BoxIcon shape={shape} />
      <Heading name={system.name} status={elementStatus(system)} hidden={isClosed ? system.items!.length : 0} />
      <Summary label={system.kind} text={valueOf(system.stack)} />
      <Ends middle={`${HEADING_MIDDLE}px`} />
    </div>
  );
}

function ItemBox({ data: { item, system } }: NodeProps<ItemNode>) {
  const status = itemStatus(item, system);
  return (
    <div className={`item ${status}`}>
      <BoxIcon shape={shapeOf(item)} />
      <Heading name={item.name} status={status === elementStatus(system) ? undefined : status} />
      <Summary label={itemLabel(item)} text={itemSummary(item)} />
      <Ends />
    </div>
  );
}

function ResourceBox({ data: { resource, owner }, width = 0, height = 0 }: NodeProps<ResourceNode>) {
  return (
    <div className={`resource ${resource.type} ${elementStatus(resource)}`}>
      <Outline shape={resource.type} width={width} height={height} />
      <BoxIcon shape={resource.type} />
      <Heading name={resource.name} status={elementStatus(resource)} />
      <Summary label={`shared ${resource.type}`} text={valueOf(resource.technology)} />
      <Summary text={owner && `Owner: ${owner}`} />
      <Ends />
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
      <Handle
        id="link"
        className="link-dot"
        type="source"
        title="Drag to another box to link them"
        position={Position.Right}
        style={{ top: middle }}
      />
    </>
  );
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
