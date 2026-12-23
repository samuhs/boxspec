import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useEdge,
  useInternalNode,
  useReactFlow,
  type Edge,
  type EdgeTypes,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";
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

type SystemNode = Node<{ system: System; isClosed: boolean }, "system">;
type ItemNode = Node<{ item: Item; system: System }, "item">;
type ResourceNode = Node<{ resource: SharedResource; owner: string | undefined }, "resource">;

const nodeTypes: NodeTypes = { system: SystemFrame, item: ItemBox, resource: ResourceBox };
/** Arrows leave a little below where they arrive, so that two opposite ones stay apart. */
const ENDS = { arrive: -6, leave: 6 };
/** Those of a whole system belong to its heading, and not to the items below it. */
const HEADING_MIDDLE = 26;

/** The controls are on the left side. */
const FIT: FitViewOptions = { padding: { x: "32px", y: "32px", left: "72px" }, maxZoom: 1 };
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
  onSelect: (id: string | undefined) => void;
  onMove: (id: string, position: Point) => void;
  /** A line was dragged from one box to another. */
  onLink: (from: string, to: string) => void;
}

export function Drawing({ diagram, selected, created, canChange, onSelect, onMove, onLink }: Props) {
  const [moved, setMoved] = useState<Moved>();
  const { nodes, edges } = useMemo(() => draw(diagram, moved), [diagram, moved]);
  /** The box where the line that is being dragged starts. */
  const [origin, setOrigin] = useState<string>();
  const shown = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        selected: node.id === selected,
        ...(origin && canDrop(diagram, origin, node.id) && { className: "can-drop" }),
      })),
    [diagram, nodes, selected, origin],
  );
  const shownEdges = useMemo(() => edges.map((edge) => ({ ...edge, selected: edge.id === selected })), [edges, selected]);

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
      nodesDraggable={canChange}
      onNodeDrag={(_, { id, position }) => setMoved({ id, ...position })}
      onNodeDragStop={(_, node) => drop(node)}
      nodesConnectable={canChange}
      connectOnClick={false}
      connectionRadius={0} // The line can be dropped anywhere in a box, and not only near its border.
      onConnectStart={(_, { nodeId }) => setOrigin(nodeId ?? undefined)}
      onConnectEnd={(event, { fromNode }) => {
        setOrigin(undefined);
        const target = boxUnder(event);
        if (fromNode && target && canDrop(diagram, fromNode.id, target)) onLink(fromNode.id, target);
      }}
      onNodeClick={(_, { id }) => onSelect(id)}
      onEdgeClick={(_, { id }) => onSelect(id)}
      onPaneClick={() => onSelect(undefined)}
      elevateNodesOnSelect={false} // It would also raise the arrows of the box, over what is written on them.
      elevateEdgesOnSelect={false} // It would cover what is written on them.
      deleteKeyCode={null}
      selectionKeyCode={null}
      panActivationKeyCode={null}
      panOnScroll
      minZoom={0.05}
      maxZoom={2}
      fitView
      fitViewOptions={FIT}
      attributionPosition="top-right"
      ariaLabelConfig={{
        "node.a11yDescription.default": "Enter goes to the quick text, where -> links it to another box, F4 goes to the fields, F2 renames, Delete removes, and Space collapses or expands a system.",
        "edge.a11yDescription.default": "F4 goes to the fields, and Delete removes the relation.",
      }}
    >
      <Background variant={BackgroundVariant.Lines} gap={24} />
      <KeepInView created={created} />
      <Controls showInteractive={false} position="top-left" fitViewOptions={FIT} />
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

/** The box on top where the mouse, or a finger, was released. */
function boxUnder(event: MouseEvent | TouchEvent): string | undefined {
  const { clientX, clientY } = "changedTouches" in event ? event.changedTouches[0]! : event;
  const boxes = document.elementsFromPoint(clientX, clientY).map((place) => place.closest<HTMLElement>(".react-flow__node"));
  return boxes.find((box) => box !== null)?.dataset.id;
}

/** Room for the line around a selected box. */
const EDGE = 8;

/** Shows the whole drawing when a new box or arrow is not all in the part that the author sees. */
function KeepInView({ created }: Pick<Props, "created">) {
  const { fitView } = useReactFlow();
  const id = created?.id ?? "";
  const [node, edge] = [useInternalNode(id), useEdge(id)];
  const isDrawn = node !== undefined || edge !== undefined;
  const last = useRef<Props["created"]>(undefined);
  useEffect(() => {
    // Once for each one: after that, the author decides what to see.
    if (!created || !isDrawn || last.current === created) return;
    const show = () => {
      last.current = created;
      const area = document.querySelector(".react-flow")?.getBoundingClientRect();
      const drawn = document.querySelector<HTMLElement | SVGElement>(
        `:is(.react-flow__node, .react-flow__edge)[data-id="${CSS.escape(created.id)}"]`,
      );
      if (!area || !drawn) return;
      if (created.takesFocus) drawn.focus();
      const box = drawn.getBoundingClientRect();
      const isInside =
        box.left >= area.left + EDGE &&
        box.right <= area.right - EDGE &&
        box.top >= area.top + EDGE &&
        box.bottom <= area.bottom - EDGE;
      if (!isInside) void fitView(FIT);
    };
    // The open decisions of the new box take room from the drawing, which only knows it after the next frame.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(show)));
    return () => cancelAnimationFrame(frame);
  }, [created, isDrawn, fitView]);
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
    return [{ id: element.id, type: "resource", data: { resource: element, owner }, ariaLabel: label, ...place(box) }];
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
      ...place(box),
    },
    ...(isClosed ? [] : (system.items ?? [])).map((item, index): ItemNode => ({
      id: item.id,
      type: "item",
      parentId: system.id,
      draggable: false,
      data: { item, system },
      ariaLabel: `${capitalize(item.type)} ${item.name} of ${system.name}, ${itemStatus(item, system)}`,
      ...place(itemBox(index, box.itemWidth)),
    })),
  ];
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

function SystemFrame({ data: { system, isClosed } }: NodeProps<SystemNode>) {
  return (
    <div className={`frame ${elementStatus(system)}`}>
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
      <Heading name={item.name} status={status === elementStatus(system) ? undefined : status} />
      <Summary label={itemLabel(item)} text={itemSummary(item)} />
      <Ends />
    </div>
  );
}

function ResourceBox({ data: { resource, owner } }: NodeProps<ResourceNode>) {
  return (
    <div className={`resource ${elementStatus(resource)}`}>
      <Heading name={resource.name} status={elementStatus(resource)} />
      <Summary label={`shared ${resource.type}`} text={valueOf(resource.technology)} />
      <Summary text={owner && `Owner: ${owner}`} />
      <Ends />
    </div>
  );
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
