import type { ReactNode } from "react";
import { BOX_KINDS, SHAPE_FORMS, type DiagramElement, type GenericShape, type Item } from "../core/index.js";
import type { Part } from "./fields.js";

type KnownKind = (typeof BOX_KINDS)[number];

/** Everything that has a drawing of its own. A system is drawn as its kind, if boxspec knows it. */
export type ShapeId =
  | KnownKind
  | (DiagramElement | Item)["type"]
  | GenericShape["shape"]
  | "project";

export function shapeOf(element: DiagramElement | Item): ShapeId {
  const kind = "kind" in element ? element.kind?.trim().toLowerCase() : undefined;
  return BOX_KINDS.find((known) => known === kind) ?? (element.type as ShapeId);
}

/** Of what is selected. An arrow and the diagram have none. */
export function shapeOfPart({ target, values }: Pick<Part, "target" | "values">): ShapeId | undefined {
  if (target.kind === "element") return shapeOf(values as unknown as DiagramElement | Item);
  if (target.kind === "shape") return (values as unknown as GenericShape).shape;
  return target.kind === "project" ? "project" : undefined;
}

/** What a screen reader says for each drawing. */
export const SHAPE_NAMES: Record<ShapeId, string> = {
  api: "API",
  worker: "Worker",
  dag: "DAG",
  frontend: "Frontend",
  agent: "Agent",
  system: "System",
  database: "Database",
  queue: "Queue",
  dataset: "Dataset / feature store",
  modelRegistry: "Model registry",
  vectorStore: "Vector store",
  table: "Table",
  model: "Model",
  training: "Training",
  evaluation: "Evaluation",
  monitoring: "Monitoring",
  llm: "LLM",
  prompt: "Prompt",
  endpoint: "Endpoint",
  tool: "Tool",
  component: "Component",
  rectangle: "Rectangle",
  circle: "Circle",
  triangle: "Triangle",
  diamond: "Diamond",
  project: "Project",
  hypothesis: "Hypothesis",
  premises: "Premises",
  data: "Data",
  baseline: "Baseline",
  variant: "Variant",
  metric: "Metric",
  protocol: "Protocol",
  decisionCriterion: "Decision criterion",
  result: "Result",
};

/** Lines on a square of 24, without colours of their own. */
const ICONS: Record<ShapeId, ReactNode> = {
  // A plate with the corners cut, and what goes in and out.
  api: (
    <>
      <path d="M7.500 3.500h9l4 4v9l-4 4h-9l-4-4v-9z" />
      <path d="M7.500 9.800H16M13.500 7.300 16 9.800l-2.500 2.500M16.500 14.700H8M10.500 12.200 8 14.700l2.500 2.500" />
    </>
  ),
  // A gear.
  worker: (
    <>
      <path d="M12 2.800v3M12 18.200v3M2.800 12h3M18.200 12h3M5.500 5.500l2.100 2.100M16.400 16.400l2.100 2.100M5.500 18.500l2.100-2.100M16.400 7.600l2.100-2.100" className="thick" />
      <circle cx="12" cy="12" r="6.300" />
      <circle cx="12" cy="12" r="2.300" />
    </>
  ),
  // Nodes, linked from left to right.
  dag: (
    <>
      <path d="M6.600 10.800 10 7.300M6.600 13.200 10 16.700M14 7.300l3.400 3.500M14 16.700l3.400-3.500" />
      <circle cx="4.800" cy="12" r="2.300" />
      <circle cx="12" cy="5.500" r="2.300" />
      <circle cx="12" cy="18.500" r="2.300" />
      <circle cx="19.200" cy="12" r="2.300" />
    </>
  ),
  // A browser window.
  frontend: (
    <>
      <rect x="2.800" y="4.200" width="18.400" height="15.600" rx="2.200" />
      <path d="M2.800 9h18.400M6 6.600h.01M8.600 6.600h.01M11.200 6.600h.01" />
      <path d="M6.500 12.800h5M6.500 16h8" />
    </>
  ),
  // A head with an antenna.
  agent: (
    <>
      <path d="M12 7.500V4.800" />
      <circle cx="12" cy="3.600" r="1.200" />
      <rect x="4.300" y="7.500" width="15.400" height="12.500" rx="5" />
      <path d="M9.200 12.200v1.600M14.800 12.200v1.600M2.300 12.300v3M21.700 12.300v3" />
    </>
  ),
  // A crate.
  system: <path d="M12 3.300 20 7.600v8.800l-8 4.300-8-4.300V7.600zM4 7.600l8 4.300 8-4.300M12 11.900v8.800" />,
  database: (
    <>
      <ellipse cx="12" cy="6" rx="7.500" ry="2.700" />
      <path d="M4.500 6v12c0 1.500 3.400 2.700 7.500 2.700s7.500-1.200 7.500-2.700V6M4.500 12c0 1.500 3.400 2.700 7.500 2.700s7.500-1.200 7.500-2.700" />
    </>
  ),
  // A pipe with messages in it.
  queue: (
    <>
      <path d="M5 6.500h14c1.400 0 2.300 2.500 2.300 5.500s-.9 5.500-2.300 5.500H5c-1.400 0-2.300-2.500-2.300-5.500S3.600 6.500 5 6.500z" />
      <path d="M19 6.500c-1.400 0-2.300 2.500-2.300 5.500s.9 5.500 2.300 5.500M6.300 9.800v4.400M9.700 9.800v4.400M13.100 9.800v4.400" />
    </>
  ),
  // The way into something.
  endpoint: <path d="M2.800 12h10.400M9.700 8.500l3.500 3.500-3.500 3.500M13 4h5.200a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H13" />,
  // A wrench.
  tool: (
    <path d="M16.300 4.200 14.400 7l2.600 2.600 2.800-1.900a5 5 0 0 1-6.600 5.900l-5.600 5.700a2.050 2.050 0 0 1-2.900-2.900l5.700-5.600a5 5 0 0 1 5.900-6.600z" />
  ),
  // A part with two connectors.
  component: (
    <>
      <path d="M7 7.500V6a1.500 1.500 0 0 1 1.500-1.500H19A1.500 1.500 0 0 1 20.500 6v12a1.500 1.500 0 0 1-1.500 1.500H8.500A1.500 1.500 0 0 1 7 18v-1.500M7 10.500v3" />
      <path d="M3.500 7.500h6.500v3H3.500zM3.500 13.500h6.500v3H3.500z" />
    </>
  ),
  // A table of rows, with a header and a feature column.
  dataset: (
    <>
      <rect x="3.200" y="4.000" width="17.600" height="16.000" rx="1.800" />
      <path d="M3.200 8.200h17.600M3.200 12.200h17.600M3.200 16.200h17.600M8.800 8.200v11.800" />
    </>
  ),
  // Stacked versions of a model.
  modelRegistry: (
    <>
      <path d="M5.000 8.400 12 4.800l7 3.600-7 3.600z" />
      <path d="M9.400 8.400h5.200" />
      <path d="M5.000 12.200 12 15.800l7-3.600" />
      <path d="M5.000 15.800 12 19.400l7-3.600" />
    </>
  ),
  // A grid with a header row: three columns, not the dataset feature column.
  table: (
    <>
      <rect x="3.200" y="4.000" width="17.600" height="16.000" rx="1.800" />
      <path className="thick" d="M3.200 8.400h17.600" />
      <path d="M9.067 8.400v11.600M14.933 8.400v11.600M3.200 12.267h17.600M3.200 16.133h17.600" />
    </>
  ),
  // Points in a vector space.
  vectorStore: (
    <>
      <path d="M4.200 3.800v16.000h16.000" />
      <circle cx="8.200" cy="14.600" r="1.350" />
      <circle cx="11.000" cy="8.600" r="1.350" />
      <circle cx="14.600" cy="12.200" r="1.350" />
      <circle cx="17.800" cy="7.000" r="1.350" />
      <circle cx="13.200" cy="16.200" r="1.350" />
    </>
  ),
  // A learned artifact: a rounded box with a curve, and a lead on each side.
  model: (
    <>
      <path d="M6.400 6.800h11.200a2 2 0 0 1 2 2v6.400a2 2 0 0 1-2 2H6.400a2 2 0 0 1-2-2V8.800a2 2 0 0 1 2-2z" />
      <path d="M7.600 13.600c1.300-2.800 2.500-2.800 3.800 0s2.500 2.800 4.000 0" />
      <path d="M2.600 12h1.800M19.600 12h1.800" />
    </>
  ),
  // A loop that updates a model.
  training: (
    <>
      <path d="M18.400 7.800A7.200 7.200 0 1 1 8.400 5.000" />
      <path d="M8.400 2.600v3.200h3.200" />
      <rect x="8.400" y="8.400" width="7.200" height="7.200" rx="1.500" />
    </>
  ),
  // A clipboard with a check.
  evaluation: (
    <>
      <rect x="5.200" y="4.800" width="13.600" height="15.400" rx="1.800" />
      <path d="M9.000 4.800V3.800A1.400 1.400 0 0 1 10.400 2.400h3.200A1.400 1.400 0 0 1 15.000 3.800v1" />
      <path d="M8.600 12.800 10.800 15.000 15.600 10.000" />
    </>
  ),
  // A screen with a pulse.
  monitoring: (
    <>
      <rect x="2.800" y="3.800" width="18.400" height="13.200" rx="1.800" />
      <path d="M8.400 20.200h7.200M12 17.000v3.200" />
      <path d="M5.600 11.000h2.600l1.600-3.400 2.400 6.400 1.600-3.000h4.600" />
    </>
  ),
  // A speech bubble with tokens.
  llm: (
    <>
      <path d="M5.200 4.800h13.600a2.200 2.200 0 0 1 2.200 2.200v6.800a2.200 2.200 0 0 1-2.200 2.200H11.000L7.200 19.600v-3.600H5.200A2.200 2.200 0 0 1 3.000 13.800V7.000A2.200 2.200 0 0 1 5.200 4.800z" />
      <path d="M8.200 10.400h.01M12.000 10.400h.01M15.800 10.400h.01" />
    </>
  ),
  // A page with a prompt caret.
  prompt: (
    <>
      <path d="M6.000 3.400h8.200L18.800 8.000v12.600H6.000z" />
      <path d="M14.200 3.400V8.000h4.600" />
      <path d="M8.800 12.400 11.400 14.800 8.800 17.200" />
      <path d="M12.600 17.200h3.800" />
    </>
  ),
  rectangle: <rect x="2.800" y="6" width="18.400" height="12" rx="1" />,
  // A flask: the claim under test.
  hypothesis: (
    <>
      <path d="M9.200 3.400h5.600" />
      <path d="M10.400 3.400v5.400L5.800 18.400A2.200 2.200 0 0 0 7.800 21.400h8.400a2.200 2.200 0 0 0 2-3L13.600 8.800V3.400" />
      <path d="M8.400 15.200h7.200" />
    </>
  ),
  // Assumptions stacked as a foundation.
  premises: (
    <>
      <path d="M3.800 16.600h16.400v3.200H3.800z" />
      <path d="M5.800 12.200h12.400v3.200H5.800z" />
      <path d="M7.800 7.800h8.400v3.200H7.800z" />
      <path d="M12.000 4.200v3.600" />
    </>
  ),
  // A sheet with a time window, distinct from the dataset table.
  data: (
    <>
      <rect x="3.400" y="4.200" width="17.200" height="15.600" rx="1.800" />
      <path d="M3.400 8.400h17.200" />
      <path d="M7.200 4.200V2.800M16.800 4.200V2.800" />
      <path d="M7.000 12.200h10.000M7.000 15.800h7.200" />
    </>
  ),
  // A flag on the reference of what wins today.
  baseline: (
    <>
      <path d="M6.200 3.600v16.800" />
      <path d="M6.200 4.400h11.200l-2.600 3.600 2.600 3.600H6.200" />
      <path d="M4.200 20.400h8.400" />
    </>
  ),
  // Two runs: the second one is the change.
  variant: (
    <>
      <rect x="3.600" y="5.000" width="6.400" height="14.000" rx="1.400" />
      <rect x="14.000" y="5.000" width="6.400" height="14.000" rx="1.400" />
      <path d="M15.800 12.000h2.800M17.200 10.600v2.800" />
    </>
  ),
  // A target with a threshold.
  metric: (
    <>
      <circle cx="12.000" cy="12.000" r="8.200" />
      <circle cx="12.000" cy="12.000" r="4.400" />
      <circle cx="12.000" cy="12.000" r="1.200" />
      <path d="M12.000 3.800v2.200" />
    </>
  ),
  // Numbered steps of a run.
  protocol: (
    <>
      <rect x="5.000" y="3.600" width="14.000" height="16.800" rx="1.800" />
      <path d="M8.400 8.200h1.600M8.400 12.000h1.600M8.400 15.800h1.600" />
      <path d="M12.000 8.200h4.200M12.000 12.000h4.200M12.000 15.800h3.200" />
    </>
  ),
  // The existing diamond geometry, as its own type.
  decisionCriterion: (
    <>
      <path d="M12 3.300 21.200 12 12 20.700 2.800 12z" />
      <path d="M8.600 12.000h6.800" />
    </>
  ),
  // A measured score, filled after the run.
  result: (
    <>
      <path d="M4.200 18.800h15.600" />
      <path d="M6.400 18.800V12.400" />
      <path d="M12.000 18.800V8.200" />
      <path d="M17.600 18.800V14.600" />
      <path d="M9.200 6.200 12.000 3.800 14.800 6.200" />
      <path d="M12.000 3.800v4.400" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="8.500" />,
  triangle: <path d="M12 3.800 21 19.500H3z" />,
  diamond: <path d="M12 3.300 21.200 12 12 20.700 2.800 12z" />,
  // A frame with a name, and nothing in it.
  project: <path d="M2.800 7.800h18.400v11.700H2.800zM2.800 7.800V4.500h8.500v3.300" />,
};

/** How it looks on its own: solid, soft inside a system, and only in lines for what is no part of one. */
export type IconLook = "solid" | "soft" | "plain";

/** The class that gives something the colors of a kind. */
export function lookClass(shape: ShapeId): string {
  return `look-${shape}`;
}

function lookOf(shape: ShapeId): IconLook {
  if (
    shape === "endpoint" ||
    shape === "tool" ||
    shape === "component" ||
    shape === "model" ||
    shape === "training" ||
    shape === "evaluation" ||
    shape === "monitoring" ||
    shape === "llm" ||
    shape === "prompt"
  ) {
    return "soft";
  }
  if (shape === "decisionCriterion") return "plain";
  return shape === "project" || SHAPE_FORMS.some((form) => form === shape) ? "plain" : "solid";
}

/** Without a label, what is around it already says what it is. */
export function ShapeIcon({ shape, label, look = lookOf(shape) }: { shape: ShapeId; label?: string; look?: IconLook }) {
  return (
    <svg
      className={`shape-icon ${look} ${lookClass(shape)}`}
      viewBox="0 0 24 24"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {ICONS[shape]}
    </svg>
  );
}

interface Size {
  width: number;
  height: number;
}

/**
 * The border of a whole box. Whatever its form, it touches both sides where the arrows arrive:
 * beside the heading of a system, and in the middle of a shared resource.
 */
export function Outline({ shape, width: w, height: h }: Size & { shape: ShapeId }) {
  return (
    <svg className={`outline ${lookClass(shape)}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {outline(shape, w, h)}
    </svg>
  );
}

function outline(shape: ShapeId, w: number, h: number): ReactNode {
  switch (shape) {
    case "api": {
      const cut = 14;
      return <path className="body" d={`M${cut} 0H${w - cut}L${w} ${cut}V${h - cut}L${w - cut} ${h}H${cut}L0 ${h - cut}V${cut}z`} />;
    }
    case "worker": {
      const [tooth, first] = [22, 12];
      const teeth = Math.floor((w - 2 * first) / tooth);
      const start = (w - teeth * tooth) / 2;
      return <path className="body" d={`M0 9a9 9 0 0 1 9 -9H${start}${"h5l2 -6h8l2 6h5".repeat(teeth)}H${w - 9}a9 9 0 0 1 9 9V${h - 14}a14 14 0 0 1 -14 14H14a14 14 0 0 1 -14 -14z`} />;
    }
    case "dag": {
      const nodes = [0.12, 0.5, 0.88].map((place) => place * w);
      return (
        <>
          <rect className="body" width={w} height={h} rx="14" />
          {nodes.map((x) => (
            <circle key={x} className="body" cx={x} cy="0" r="5.500" />
          ))}
        </>
      );
    }
    case "frontend":
      return (
        <>
          <rect className="body" width={w} height={h} rx="14" />
          <path d={`M0 12H${w}`} />
          <path className="dots" d="M10 6h.01M17 6h.01M24 6h.01" />
        </>
      );
    case "agent":
      return (
        <>
          <path d={`M${w / 2} 0v-7`} />
          <circle className="body" cx={w / 2} cy="-10" r="3.500" />
          <rect className="body" width={w} height={h} rx="24" />
        </>
      );
    case "database": {
      const [rx, ry] = [w / 2, 9];
      return (
        <>
          <path className="body" d={`M0 ${ry}A${rx} ${ry} 0 0 1 ${w} ${ry}V${h - ry}A${rx} ${ry} 0 0 1 0 ${h - ry}z`} />
          <path d={`M0 ${ry}A${rx} ${ry} 0 0 0 ${w} ${ry}`} />
        </>
      );
    }
    case "queue": {
      const [rx, ry] = [11, h / 2];
      const messages = [0, 1, 2].map((index) => w - 40 - index * 24);
      return (
        <>
          <path className="body" d={`M${rx} 0H${w - rx}A${rx} ${ry} 0 0 1 ${w - rx} ${h}H${rx}A${rx} ${ry} 0 0 1 ${rx} 0z`} />
          <path d={`M${w - rx} 0A${rx} ${ry} 0 0 0 ${w - rx} ${h}`} />
          {messages.map((x) => (
            <path key={x} className="message" d={`M${x - 8} ${h - 22}h16v11h-16zl8 6 8-6`} />
          ))}
        </>
      );
    }
    case "circle":
      return <ellipse className="body" cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} />;
    case "triangle":
      return <path className="body" d={`M${w / 2} 0L${w} ${h}H0z`} />;
    case "diamond":
    case "decisionCriterion":
      return <path className="body" d={`M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}z`} />;
    default:
      return <rect className="body" width={w} height={h} rx="12" />;
  }
}
