import {
  Background,
  BackgroundVariant,
  Handle,
  Position,
  ReactFlow,
  useEdge,
  useInternalNode,
  useViewport,
  type Edge,
  type EdgeTypes,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  elementStatus,
  findById,
  itemStatus,
  valueOf,
  type Diagram,
  type Item,
  type Status,
} from "../core/index.js";
import type { ArrowLook } from "./arrow-line.js";
import type { Box, Point } from "./box.js";
import { boxesUnder } from "./box-under.js";
import { FlowArrow, type FlowData } from "./flow-arrow.js";
import { anyFill, isFilled, lineOver, lookOfArrow, lookOfBox } from "./paint.js";
import type { Move } from "./intent.js";
import type { Arrived } from "./outside.js";
import {
  pictureOf,
  type ItemData,
  type PictureArrow,
  type ResourceData,
  type ShapeData,
  type SystemData,
  type Tag,
} from "./picture.js";
import { ENDS, HEADING_MIDDLE } from "./placement.js";
import { ProjectFrame, Resizing, type ProjectNode } from "./project-frame.js";
import { RelationArrow, type Arrow } from "./relation-arrow.js";
import { lookClass, Outline, SHAPE_NAMES, ShapeIcon, shapeOf, type IconLook, type ShapeId } from "./shapes.js";
import type { MouseMode } from "./toolbar.js";
import { afterFrame, fitOptions, isInFreeArea, useView, viewChoice } from "./view.js";
import { ZOOM } from "./zoom.js";

/** The colors and lines that the author chose, for the style sheet. */
interface Look {
  paint: CSSProperties | undefined;
  /** Whether it can be over the fill of another box. What shows that it is selected must be seen there too. */
  isOverFill: boolean;
}

/** What each box shows. `role` says what it is. */
type BoxNode<Data, Type extends string> = Node<Data & { role: string; look: Look }, Type>;
type SystemNode = BoxNode<SystemData, "system">;
type ItemNode = BoxNode<ItemData, "item">;
type ResourceNode = BoxNode<ResourceData, "resource">;
type ShapeNode = BoxNode<ShapeData, "shape">;

const nodeTypes: NodeTypes = { system: SystemFrame, item: ItemBox, resource: ResourceBox, shape: ShapeBox, project: ProjectFrame };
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
  /** The last thing that changed outside the page. */
  arrived: Arrived | undefined;
  canChange: boolean;
  mode: MouseMode;
  /** While two boxes are being linked, the box where the new relation starts. */
  linkOrigin: string | undefined;
  /** Whether there are dots behind the boxes. */
  hasGrid: boolean;
  /** The system or project that a shape from the palette is over. */
  dropTarget: string | undefined;
  /** A click on a box, on an arrow or on nothing. */
  onSelect: (id: string | undefined) => void;
  /** A box or a frame got another place or, a frame, another size. */
  onMove: (move: Move) => void;
  /** A line was dragged from one box to another. */
  onLink: (from: string, to: string) => void;
}

export function Drawing(props: Props) {
  const { diagram, selected, created, arrived, canChange, mode, linkOrigin, hasGrid, dropTarget, onSelect, onMove, onLink } = props;
  const [move, setMove] = useState<Move>();
  const { zoom } = useViewport();
  const { nodes, edges, joined } = useMemo(() => draw(diagram, move, zoom), [diagram, move, zoom]);
  const marked = useMarked(arrived);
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
          marked.has(node.id) && "arrived",
        ]
          .filter(Boolean)
          .join(" "),
      })),
    [diagram, nodes, selected, origin, dropTarget, linkOrigin, joined, marked],
  );
  const shownEdges = useMemo(() => edges.map((edge) => ({ ...edge, selected: edge.id === selected })), [edges, selected]);

  const end = (last: Move) => {
    setMove(undefined);
    onMove(last);
  };
  // Always the same, because React Flow starts a drag with a finger again when it gets another one.
  const lastEnd = useRef(end);
  useEffect(() => void (lastEnd.current = end));
  const resizing = useMemo(
    () => ({
      onResize: (id: string, { x, y, ...size }: Box) => setMove({ id, position: { x, y }, size }),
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
        onNodeDrag={(_, { id, position }) => setMove({ id, position })}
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
        // A press of the mouse also starts a move, even if nothing moves. One step of the wheel only starts it.
        onMoveStart={(event) => event?.type === "wheel" && (viewChoice.isAuthors = true)}
        onMove={(event) => event && (viewChoice.isAuthors = true)} // Without an event, it was the page.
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
        {hasGrid && <Background variant={BackgroundVariant.Dots} gap={25} size={2} />}
        <KeepInView created={created} />
        <FollowArrived arrived={arrived} />
      </ReactFlow>
    </Resizing>
  );
}

/**
 * An item is not linked to its own system this way, because that is where the line passes on its way out.
 * The quick text can do it. A project is not an end of an arrow.
 */
function canDrop(diagram: Diagram, from: string, to: string): boolean {
  return to !== from && to !== findById(diagram, from)?.system?.id && findById(diagram, to)?.kind !== "project";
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
    return afterFrame(show); // The panels and the open decisions may cover more now.
  }, [created, isDrawn, fit]);
  return null;
}

/** How long the author has to notice what someone else changed, in milliseconds. */
const MARK_FOR = 4000;

/** Each box for its own time, even if others arrive meanwhile. */
function useMarked(arrived: Arrived | undefined): ReadonlySet<string> {
  const [marks, setMarks] = useState<ReadonlyMap<string, Arrived>>(new Map());
  useEffect(() => {
    if (!arrived) return;
    setMarks((old) => new Map([...old, ...[...arrived.changed].map((id) => [id, arrived] as const)]));
    setTimeout(() => setMarks((old) => new Map([...old].filter(([, mark]) => mark !== arrived))), MARK_FOR);
  }, [arrived]);
  return useMemo(() => new Set(marks.keys()), [marks]);
}

/** Shows the whole drawing when someone else adds boxes, until the author moves the view. */
function FollowArrived({ arrived }: Pick<Props, "arrived">) {
  const { fit } = useView();
  useEffect(() => {
    if (!arrived?.added.size) return;
    return afterFrame(() => {
      // Nothing may move under a box that the author is dragging.
      if (!viewChoice.isAuthors && !document.querySelector(".react-flow__node.dragging")) fit();
    });
  }, [arrived, fit]);
  return null;
}

/** The picture for React Flow, in the colors that the author chose. */
function draw(
  diagram: Diagram,
  move: Move | undefined,
  zoom: number,
): { nodes: Node[]; edges: Edge[]; joined: string | undefined } {
  const { frames, boxes, arrows, joined } = pictureOf(diagram, move, zoom);
  const hasFill = anyFill(diagram);
  const projects = frames.map(({ id, name, spokenName, role, box }): ProjectNode => ({
    id,
    type: "project",
    data: { name, paint: lookOfBox(diagram, id) },
    ariaLabel: spokenName,
    ...spoken(role),
    ...place(box),
    zIndex: UNDER,
    style: { pointerEvents: "none" },
  }));
  const nodes = boxes.map(({ id, type, data, spokenName, role, box }): Node => {
    // Only the border of a whole system or shared resource says that it exists already.
    const element = type === "system" ? data.system : type === "resource" ? data.resource : undefined;
    const isDashed = element !== undefined && elementStatus(element) === "existing";
    return {
      id,
      type,
      data: { ...data, role, look: { paint: lookOfBox(diagram, id, isDashed), isOverFill: hasFill } },
      ariaLabel: spokenName,
      ...spoken(role),
      ...place(box),
      ...(type === "item" && { parentId: data.system.id, draggable: false }),
      // Only what is inside its outline is the shape. Beside a circle, the mouse is at what is behind it.
      ...(type === "shape" && { zIndex: OVER.shape, style: { pointerEvents: "none" } }),
    };
  });
  return {
    // First, so that Tab goes to a project before what is in it.
    nodes: [...projects, ...nodes],
    edges: arrows.map((arrow) => edgeOf(diagram, arrow, hasFill)),
    joined,
  };
}

/** What a screen reader says that the box is, after its name. */
function spoken(what: string) {
  return { domAttributes: { "aria-roledescription": what } };
}

function place({ x, y, width, height }: Box) {
  // "measured" keeps React Flow from forgetting where the arrows end each time that a box changes.
  return { position: { x, y }, width, height, measured: { width, height } };
}

/** `hasFill` is whether any box has a fill. A flow can pass over any of them. */
function edgeOf(diagram: Diagram, arrow: PictureArrow, hasFill: boolean): Edge<Arrow> | Edge<FlowData> {
  const { id, spokenName, from, to, text, textAt } = arrow;
  const ends = {
    id,
    source: from.id,
    target: to.id,
    // React Flow needs one that exists. An arrow that ends at the top or at the bottom knows by itself where that is.
    sourceHandle: from.isShape ? "out" : `out-${from.side === "left" ? "left" : "right"}`,
    targetHandle: to.isShape ? "in" : `in-${to.side === "left" ? "left" : "right"}`,
    ariaLabel: spokenName,
  };
  if (arrow.type === "flow") {
    const { path, label } = arrow;
    const look: ArrowLook = { ...lookOfArrow(diagram, id), halo: hasFill ? "always" : undefined };
    return { ...ends, type: "flow", zIndex: OVER.flow, data: { path, text, label, textAt, ...look } };
  }
  const { route, isInside, fill } = arrow;
  const look: ArrowLook = {
    ...lookOfArrow(diagram, id, isInside ? lineOver(fill) : undefined),
    halo: fill ? (isInside ? "selected" : "always") : undefined,
  };
  return {
    ...ends,
    type: "relation",
    data: { route, isInside, text, textAt, verdict: arrow.verdict, duplicate: arrow.duplicate, ...look },
  };
}

function lookProps({ paint, isOverFill }: Look, classes: string) {
  return { className: `${classes}${isFilled(paint) ? " filled" : ""}${isOverFill ? " over-fill" : ""}`, style: paint };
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

function ItemBox({ data: { item, system, role, look } }: NodeProps<ItemNode>) {
  const status = itemStatus(item, system);
  const shape = shapeOf(item);
  return (
    <div {...lookProps(look, `item ${status} ${lookClass(shape)}`)}>
      <BoxIcon shape={shape} look="soft" />
      <Heading name={item.name} status={status === elementStatus(system) ? undefined : status} />
      <Summary label={role} text={itemSummary(item)} />
      <Ends />
    </div>
  );
}

function ResourceBox({ data: { resource, owner, tag, role, look, missing, duplicate, layout }, width = 0, height = 0 }: NodeProps<ResourceNode>) {
  if (resource.type === "decisionCriterion") {
    return <CriterionBox resource={resource} tag={tag} look={look} missing={missing} duplicate={duplicate} layout={layout!} width={width} height={height} />;
  }
  const shape = shapeOf(resource);
  return (
    <div {...lookProps(look, `resource ${resource.type} ${elementStatus(resource)} ${lookClass(shape)}${duplicate ? " duplicate-verdict" : ""}`)}>
      <Outline shape={shape} width={width} height={height} />
      <BoxIcon shape={shape} />
      <Heading name={resource.name} status={elementStatus(resource)} />
      <Summary label={role} text={resourceSummary(resource)} />
      <Summary text={owner && `Owner: ${owner}`} />
      <ProjectTag tag={tag} />
      <MissingVerdict missing={missing} />
      <Ends />
    </div>
  );
}

function CriterionBox({
  resource,
  tag,
  look,
  missing,
  duplicate,
  layout,
  width,
  height,
}: {
  resource: Extract<ResourceData["resource"], { type: "decisionCriterion" }>;
  tag: ResourceData["tag"];
  look: Look;
  missing: string | undefined;
  duplicate: boolean | undefined;
  layout: NonNullable<ResourceData["layout"]>;
  width: number;
  height: number;
}) {
  const { lines, textTop } = layout;
  const [label, ...rule] = lines;
  return (
    <div {...lookProps(look, `criterion look-decisionCriterion${duplicate ? " duplicate-verdict" : ""}`)}>
      <Outline shape="decisionCriterion" width={width} height={height} />
      <BoxIcon shape="decisionCriterion" look="plain" />
      <p className="criterion-label" style={{ top: textTop }}>
        {label}
      </p>
      {rule.length > 0 && (
        <p className="criterion-text" style={{ top: textTop + 18 }} title={resource.rule}>
          {rule.join("\n")}
        </p>
      )}
      <ProjectTag tag={tag} />
      <MissingVerdict missing={missing} />
      <Ends />
    </div>
  );
}

function MissingVerdict({ missing }: { missing: string | undefined }) {
  if (!missing) return null;
  return <span className="missing-verdict" title={missing} />;
}

/** The text is in lines that fit in the shape, and only those: the browser breaks none. */
function ShapeBox({ data: { shape, tag, look, layout, link }, width = 0, height = 0 }: NodeProps<ShapeNode>) {
  const { lines, isInLines, textTop } = layout;
  const isWide = isInLines || shape.text === shape.text.toUpperCase();
  return (
    <div {...lookProps(look, `generic ${shape.shape}`)}>
      <Outline shape={shape.shape} width={width} height={height} />
      <p className={`shape-text ${isInLines ? "in-lines" : ""} ${isWide ? "wide" : ""}`} style={{ top: textTop }}>
        {lines.join("\n")}
      </p>
      <ProjectTag tag={tag} />
      <Handle id="in" type="target" isConnectable={false} position={Position.Left} />
      <Handle id="out" type="source" isConnectable={false} position={Position.Right} />
      <LinkDot style={{ left: link.x, right: "auto", top: link.y, translate: "-100%" }} />
    </div>
  );
}

function BoxIcon({ shape, look }: { shape: ShapeId; look?: IconLook }) {
  return <ShapeIcon shape={shape} label={SHAPE_NAMES[shape]} {...(look && { look })} />;
}

/** To add, to edit and done. */
const STATUS_MARKS: Record<Status, string> = {
  build: "M5 1.500v7M1.500 5h7",
  change: "M1.500 8.500l.6-2.200L6.800 1.600l1.600 1.600-4.700 4.700z",
  existing: "M1.500 5.300l2.400 2.400L8.500 2.600",
};

/** `hidden` is how many items a collapsed system has. */
function Heading({ name, status, hidden = 0 }: { name: string; status: Status | undefined; hidden?: number }) {
  return (
    <p className="heading">
      <span className="name" title={name}>
        {name}
      </span>
      {hidden > 0 && <span className="hidden-items">{hidden === 1 ? "1 item" : `${hidden} items`}</span>}
      {status && (
        <span className={`status ${status}`}>
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d={STATUS_MARKS[status]} />
          </svg>
          {status}
        </span>
      )}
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

function resourceSummary(resource: {
  type: string;
  technology?: unknown;
  updateFrequency?: unknown;
  promotionRule?: string;
  embedding?: string;
  statement?: string;
  rule?: string;
  change?: string;
  current?: string;
  source?: unknown;
  value?: string;
  primary?: string;
  seeds?: string;
}): string | undefined {
  if (resource.type === "dataset") return valueOf(resource.updateFrequency as string | undefined);
  if (resource.type === "modelRegistry") return resource.promotionRule;
  if (resource.type === "vectorStore") return resource.embedding;
  if (resource.type === "table") {
    const source = resource.source;
    if (!source) return undefined;
    if (typeof source === "string") return source;
    if (typeof source === "object" && source !== null && "kind" in source) {
      const { kind, location } = source as { kind: string; location?: string };
      return location ? `${kind}: ${location}` : kind;
    }
    return undefined;
  }
  if (resource.type === "hypothesis") return resource.statement;
  if (resource.type === "decisionCriterion") return resource.rule;
  if (resource.type === "variant") return resource.change;
  if (resource.type === "baseline") return resource.current;
  if (resource.type === "data") return typeof resource.source === "string" ? resource.source : undefined;
  if (resource.type === "result") return resource.value;
  if (resource.type === "metric") return resource.primary;
  if (resource.type === "protocol") return resource.seeds;
  return valueOf(resource.technology as string | undefined);
}

function itemSummary(item: Item): string | undefined {
  switch (item.type) {
    case "endpoint":
      return item.protocol;
    case "component":
      return item.responsibility;
    case "model":
      return item.task;
    case "training":
      return item.trigger;
    case "evaluation":
      return item.metric;
    case "monitoring":
      return item.measures;
    case "llm":
      return item.model;
    case "prompt":
      return item.version;
    case "tool":
      return valueOf(item.description);
    case "database":
    case "queue":
      return valueOf(item.technology);
  }
}

/**
 * Where arrows leave and arrive, on both sides, and where the author drags a new one from. React Flow draws the
 * relations between these places, so they are where the picture says that arrows touch the box.
 */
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
