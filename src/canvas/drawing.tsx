import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type EdgeTypes,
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
  type Item,
  type ResolvedRelation,
  type SharedResource,
  type Status,
  type System,
} from "../core/index.js";
import { RelationArrow, type Arrow } from "./relation-arrow.js";
import { elementSize, itemBox, laneOffset, lanesIn, placeElements, type Box } from "./placement.js";

type SystemNode = Node<{ system: System }, "system">;
type ItemNode = Node<{ item: Item; system: System }, "item">;
type ResourceNode = Node<{ resource: SharedResource; owner: string | undefined }, "resource">;

const nodeTypes: NodeTypes = { system: SystemFrame, item: ItemBox, resource: ResourceBox };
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
      fitViewOptions={{ padding: 0.08, maxZoom: 1 }}
      attributionPosition="top-right"
      // The names of the boxes and arrows say enough: here they can only be read.
      ariaLabelConfig={{ "node.a11yDescription.default": "", "edge.a11yDescription.default": "" }}
    >
      <Background variant={BackgroundVariant.Lines} gap={24} />
      <Controls showInteractive={false} position="top-left" fitViewOptions={{ padding: 0.08, maxZoom: 1 }} />
    </ReactFlow>
  );
}

function draw(diagram: Diagram): { nodes: Node[]; edges: Edge<Arrow>[] } {
  const relations = resolveRelations(diagram);
  const boxes = placeElements(diagram, relations);
  const nodes = diagram.elements.flatMap((element): Node[] => {
    const box = boxes.get(element.id)!;
    if (isSystem(element)) return systemNodes(element, box, relations);
    const owner = diagram.elements.find(({ id }) => id === element.owner)?.name;
    const label = `Shared ${element.type} ${element.name}, ${elementStatus(element)}`;
    return [{ id: element.id, type: "resource", data: { resource: element, owner }, ariaLabel: label, ...place(box) }];
  });
  return { nodes, edges: arrows(diagram, relations, boxes) };
}

function systemNodes(system: System, box: Box, relations: ResolvedRelation[]): (SystemNode | ItemNode)[] {
  const { itemWidth } = elementSize(system, relations);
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
      ...place(itemBox(index, itemWidth)),
    })),
  ];
}

function place({ x, y, width, height }: Box) {
  return { position: { x, y }, width, height };
}

function arrows(diagram: Diagram, relations: ResolvedRelation[], boxes: Map<string, Box>): Edge<Arrow>[] {
  const lanes = new Map(
    diagram.elements.filter(isSystem).flatMap((system) => [...lanesIn(system, relations)]),
  );
  return relations.map((relation, index) => {
    const { details, from, to } = relation;
    const source = boxes.get(from.element.id)!;
    const target = boxes.get(to.element.id)!;
    const goesRight = target.x >= source.x + source.width;
    const goesLeft = target.x + target.width <= source.x;
    const isInside = !isContract(relation);
    // Between two boxes one above the other, the arrow goes round their right side.
    const outside = Math.max(source.x + source.width, target.x + target.width) + 24 + (index % 6) * 10;
    const detour = isInside ? laneOffset(lanes.get(details.id)!) : goesRight || goesLeft ? undefined : outside;
    return {
      id: details.id,
      type: "relation",
      source: details.from,
      target: details.to,
      sourceHandle: goesLeft ? "out-left" : "out-right",
      targetHandle: goesRight ? "in-left" : "in-right",
      ariaLabel: `Relation from ${endName(from)} to ${endName(to)}`,
      data: { text: isInside ? "" : describe(relation), isInside, detour },
    };
  });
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
      <Ends />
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
function Ends() {
  return (
    <>
      <Handle id="in-left" type="target" position={Position.Left} />
      <Handle id="out-left" type="source" position={Position.Left} />
      <Handle id="in-right" type="target" position={Position.Right} />
      <Handle id="out-right" type="source" position={Position.Right} />
    </>
  );
}

function capitalize(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
