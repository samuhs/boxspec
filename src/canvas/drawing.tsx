import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type EdgeTypes,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import { useMemo } from "react";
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
import { itemBox, laneOffset, lanesIn, placeElements, type Box, type ElementBox } from "./placement.js";

type SystemNode = Node<{ system: System }, "system">;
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

export function Drawing({ diagram }: { diagram: Diagram }) {
  const { nodes, edges } = useMemo(() => draw(diagram), [diagram]);
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      deleteKeyCode={null}
      selectionKeyCode={null}
      panOnScroll
      minZoom={0.15}
      maxZoom={2}
      fitView
      fitViewOptions={FIT}
      attributionPosition="top-right"
      // The names of the boxes and arrows say enough: here they can only be read.
      ariaLabelConfig={{ "node.a11yDescription.default": "", "edge.a11yDescription.default": "" }}
    >
      <Background variant={BackgroundVariant.Lines} gap={24} />
      <Controls showInteractive={false} position="top-left" fitViewOptions={FIT} />
    </ReactFlow>
  );
}

function draw(diagram: Diagram): { nodes: Node[]; edges: Edge<Arrow>[] } {
  const relations = resolveRelations(diagram);
  const boxes = placeElements(diagram, relations);
  const nodes = diagram.elements.flatMap((element): Node[] => {
    const box = boxes.get(element.id)!;
    if (isSystem(element)) return systemNodes(element, box);
    const owner = diagram.elements.find(({ id }) => id === element.owner)?.name;
    const label = `Shared ${element.type} ${element.name}, ${elementStatus(element)}`;
    return [{ id: element.id, type: "resource", data: { resource: element, owner }, ariaLabel: label, ...place(box) }];
  });
  return { nodes, edges: arrows(diagram, relations, boxes) };
}

function systemNodes(system: System, box: ElementBox): (SystemNode | ItemNode)[] {
  return [
    {
      id: system.id,
      type: "system",
      data: { system },
      ariaLabel: `System ${system.name}, ${elementStatus(system)}`,
      ...place(box),
    },
    ...(system.items ?? []).map((item, index): ItemNode => ({
      id: item.id,
      type: "item",
      parentId: system.id,
      data: { item, system },
      ariaLabel: `${capitalize(item.type)} ${item.name} of ${system.name}, ${itemStatus(item, system)}`,
      ...place(itemBox(index, box.itemWidth)),
    })),
  ];
}

function place({ x, y, width, height }: Box) {
  return { position: { x, y }, width, height };
}

function arrows(diagram: Diagram, relations: ResolvedRelation[], boxes: Map<string, ElementBox>): Edge<Arrow>[] {
  const systems = diagram.elements.filter(isSystem);
  const lanes = new Map(systems.flatMap((system) => [...lanesIn(system, relations)]));
  const taken: Box[] = [...boxes.values()];
  return relations.map((relation, index) => {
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
      route = { kind: "around", turn: edge - Math.max(start.x, end.x) + 24 + (index % 6) * 10 };
    }

    const text = isInside ? "" : describe(relation);
    const place = textPlace(arrowPath(start, end, route), text, taken);
    if (text) taken.push(place.box);
    return {
      id: details.id,
      type: "relation",
      source: details.from,
      target: details.to,
      sourceHandle: goesLeft ? "out-left" : "out-right",
      targetHandle: goesRight ? "in-left" : "in-right",
      ariaLabel: `Relation from ${endName(from)} to ${endName(to)}`,
      data: { route, isInside, text, textAt: place.progress },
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

/** Relations with the same two ends spread out, so that each one can be seen and read. */
function bowOf(relation: ResolvedRelation, relations: ResolvedRelation[]): number {
  const ends = ({ details: { from, to } }: ResolvedRelation) => [from, to].sort().join("\n");
  const same = relations.filter((other) => ends(other) === ends(relation));
  return (same.indexOf(relation) - (same.length - 1) / 2) * 32;
}

function describe({ details }: ResolvedRelation): string {
  const mode = details.sync === undefined ? undefined : details.sync ? "sync" : "async";
  return [valueOf(details.protocol), mode].filter(Boolean).join(", ");
}

function SystemFrame({ data: { system } }: NodeProps<SystemNode>) {
  return (
    <div className={`frame ${elementStatus(system)}`}>
      <Heading name={system.name} status={elementStatus(system)} />
      <Summary text={valueOf(system.stack)} />
      <Ends middle={`${HEADING_MIDDLE}px`} />
    </div>
  );
}

function ItemBox({ data: { item, system } }: NodeProps<ItemNode>) {
  const status = itemStatus(item, system);
  return (
    <div className={`item ${status}`}>
      <Heading name={item.name} status={status === elementStatus(system) ? undefined : status} />
      <Summary kind={item.type} text={itemSummary(item)} />
      <Ends />
    </div>
  );
}

function ResourceBox({ data: { resource, owner } }: NodeProps<ResourceNode>) {
  return (
    <div className={`resource ${elementStatus(resource)}`}>
      <Heading name={resource.name} status={elementStatus(resource)} />
      <Summary kind={`shared ${resource.type}`} text={valueOf(resource.technology)} />
      <Summary text={owner && `Owner: ${owner}`} />
      <Ends />
    </div>
  );
}

function Heading({ name, status }: { name: string; status: Status | undefined }) {
  return (
    <p className="heading">
      <span className="name" title={name}>
        {name}
      </span>
      {status && <span className={`status ${status}`}>{status}</span>}
    </p>
  );
}

function Summary({ kind, text }: { kind?: string; text: string | undefined }) {
  return (
    <p className="summary" title={text}>
      {kind && <span className="kind">{kind}</span>}
      {text}
    </p>
  );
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

/** Where arrows leave and arrive, on both sides. */
function Ends({ middle = "50%" }: { middle?: string }) {
  const arrive = { top: `calc(${middle} + ${ENDS.arrive}px)` };
  const leave = { top: `calc(${middle} + ${ENDS.leave}px)` };
  return (
    <>
      <Handle id="in-left" type="target" position={Position.Left} style={arrive} />
      <Handle id="out-left" type="source" position={Position.Left} style={leave} />
      <Handle id="in-right" type="target" position={Position.Right} style={arrive} />
      <Handle id="out-right" type="source" position={Position.Right} style={leave} />
    </>
  );
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
