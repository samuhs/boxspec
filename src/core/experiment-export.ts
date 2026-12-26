import { branchAction } from "./branch-action.js";
import {
  diagramKindOf,
  isExperimentType,
  type Diagram,
  type ExperimentBox,
  type MetricEntry,
  type Verdict,
} from "./diagram.js";
import { listOpenDecisions, renderOpenDecisions } from "./open-decisions.js";
import { joinLines, renderText } from "./text.js";

export const TO_DOC_FILE = "to-doc.md";
export const EXPERIMENT_PIPELINE_FILE = "experiment-pipeline.md";

const HEADER = '> Everything below is decided. Ask only about "Open decisions".';
const VERDICTS: Verdict[] = ["confirma", "refuta", "inconclusivo"];

/** The to-doc and experiment-pipeline files of an experiment drawing. */
export function exportExperiment(diagram: Diagram): { path: string; content: string }[] {
  if (diagramKindOf(diagram) !== "experiment") return [];
  return [
    { path: TO_DOC_FILE, content: renderToDoc(diagram) },
    { path: EXPERIMENT_PIPELINE_FILE, content: renderPipeline(diagram) },
  ];
}

function boxesOf(diagram: Diagram): ExperimentBox[] {
  return diagram.elements.filter((element): element is ExperimentBox => isExperimentType(element.type));
}

function boxOf<Type extends ExperimentBox["type"]>(diagram: Diagram, type: Type): Extract<ExperimentBox, { type: Type }> | undefined {
  return boxesOf(diagram).find((box): box is Extract<ExperimentBox, { type: Type }> => box.type === type);
}

function variantsOf(diagram: Diagram): Extract<ExperimentBox, { type: "variant" }>[] {
  return boxesOf(diagram).filter((box): box is Extract<ExperimentBox, { type: "variant" }> => box.type === "variant");
}

function renderToDoc(diagram: Diagram): string {
  const hypothesis = boxOf(diagram, "hypothesis");
  const premises = boxOf(diagram, "premises");
  const data = boxOf(diagram, "data");
  const baseline = boxOf(diagram, "baseline");
  const metric = boxOf(diagram, "metric");
  const protocol = boxOf(diagram, "protocol");
  const criterion = boxOf(diagram, "decisionCriterion");
  const decisions = listOpenDecisions(diagram);
  return `${[
    `# ${diagram.name}\n${HEADER}`,
    diagram.objective ? renderText("Objective", diagram.objective) : "",
    section("Hypothesis", hypothesisLines(hypothesis)),
    section("Premises", premiseLines(premises)),
    section("Baseline & Current State", baselineLines(baseline)),
    section("Success Metrics & Goals", metricLines(metric)),
    section("Experiment Stories", storyLines(diagram, hypothesis, metric)),
    section("Data Sources & Target Definition", dataLines(data)),
    section("Validation Strategy", validationLines(diagram, data, protocol, criterion)),
    section("Implementation Decisions", []),
    section("Risks, Constraints & Caveats", riskLines(protocol)),
    section("Further Notes", (diagram.notes ?? []).map((note) => `- ${note}`)),
    decisions.length ? `## Open decisions\n${renderOpenDecisions(decisions)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")}\n`;
}

function section(title: string, lines: string[]): string {
  return lines.length ? `## ${title}\n${joinLines(lines)}` : `## ${title}`;
}

function hypothesisLines(hypothesis: Extract<ExperimentBox, { type: "hypothesis" }> | undefined): string[] {
  if (!hypothesis) return [];
  return [
    hypothesis.statement ?? hypothesis.name,
    ...(hypothesis.h0 ? [`- H0: ${hypothesis.h0}`] : []),
    ...(hypothesis.h1 ? [`- H1: ${hypothesis.h1}`] : []),
    ...(hypothesis.minimumEffect ? [`- Minimum effect of interest: ${hypothesis.minimumEffect}`] : []),
  ];
}

function premiseLines(premises: Extract<ExperimentBox, { type: "premises" }> | undefined): string[] {
  return (premises?.premises ?? []).flatMap(({ assumption, check }) => [
    `- ${assumption}`,
    ...(check ? [`  checagem: ${check}`] : []),
  ]);
}

function baselineLines(baseline: Extract<ExperimentBox, { type: "baseline" }> | undefined): string[] {
  if (!baseline) return [];
  return [
    ...(baseline.current ? [`- ${baseline.current}`] : [`- ${baseline.name}`]),
    ...(baseline.reference ? [`- Reference: ${baseline.reference}`] : []),
  ];
}

function metricLines(metric: Extract<ExperimentBox, { type: "metric" }> | undefined): string[] {
  if (!metric) return [];
  const offline = [
    "### Offline Metrics",
    ...(metric.primary ? [`- Primary: ${metric.primary}${directionOf(metric.primaryDirection)}`] : []),
    ...(metric.secondary ?? []).map((entry) => `- Secondary: ${metricText(entry)}`),
    ...(metric.guardrails ?? []).map((entry) => `- Guardrail: ${metricText(entry)}`),
  ];
  const online = [
    metric.primaryOnline ? { name: metric.primary ?? "primary", direction: metric.primaryDirection, online: true } : undefined,
    ...(metric.secondary ?? []),
    ...(metric.guardrails ?? []),
  ].filter((entry): entry is MetricEntry => Boolean(entry?.online));
  return [
    ...offline,
    "",
    "### Online/Business Metrics",
    ...(online.length ? online.map((entry) => `- ${metricText(entry)}`) : ["- None marked online."]),
  ];
}

function metricText(entry: MetricEntry): string {
  return `${entry.name}${directionOf(entry.direction)}`;
}

function directionOf(direction: string | undefined): string {
  return direction ? ` (${direction})` : "";
}

function storyLines(
  diagram: Diagram,
  hypothesis: Extract<ExperimentBox, { type: "hypothesis" }> | undefined,
  metric: Extract<ExperimentBox, { type: "metric" }> | undefined,
): string[] {
  const primary = metric?.primary ?? "the primary metric";
  const effect = hypothesis?.minimumEffect ?? "the minimum effect";
  return variantsOf(diagram).map(
    (variant, index) =>
      `${index + 1}. As a Data Scientist, I want to test ${variant.change ?? variant.name} vs baseline, so that ${primary} melhora ≥ ${effect}`,
  );
}

function dataLines(data: Extract<ExperimentBox, { type: "data" }> | undefined): string[] {
  if (!data) return [];
  return [
    ...(data.source ? [`- Source: ${data.source}`] : []),
    ...(data.timeWindow ? [`- Time window: ${data.timeWindow}`] : []),
    ...(data.analysisUnit ? [`- Analysis unit: ${data.analysisUnit}`] : []),
    ...(data.target ? [`- Target: ${data.target}`] : []),
  ];
}

function validationLines(
  diagram: Diagram,
  data: Extract<ExperimentBox, { type: "data" }> | undefined,
  protocol: Extract<ExperimentBox, { type: "protocol" }> | undefined,
  criterion: Extract<ExperimentBox, { type: "decisionCriterion" }> | undefined,
): string[] {
  return [
    ...(data?.split ? [`- Split: ${data.split}`] : []),
    ...(data?.leakageRules ? [`- Leakage rules: ${data.leakageRules}`] : []),
    ...(protocol?.seeds ? [`- Seeds: ${protocol.seeds}`] : []),
    ...(protocol?.repetitions ? [`- Repetitions: ${protocol.repetitions}`] : []),
    ...(protocol?.resampling ? [`- Resampling: ${protocol.resampling}`] : []),
    ...(protocol?.confidenceLevel ? [`- Confidence level: ${protocol.confidenceLevel}`] : []),
    "",
    "### Decision rule (pre-registered)",
    criterion?.rule ?? criterion?.name ?? "Decision criterion not defined",
    ...branchLines(diagram, criterion?.id),
  ];
}

function branchLines(diagram: Diagram, from: string | undefined): string[] {
  if (!from) return [];
  const boxes = new Map(boxesOf(diagram).map((box) => [box.id, box]));
  return VERDICTS.flatMap((verdict) => {
    const relation = (diagram.relations ?? []).find((entry) => entry.from === from && entry.verdict === verdict);
    if (!relation) return [`- ${verdict}: not defined`];
    const destination = boxes.get(relation.to);
    const action = destination ? branchAction(destination) : relation.to;
    const condition = relation.condition ? ` (${relation.condition})` : "";
    return [`- ${verdict}: ${action}${condition}`];
  });
}

function riskLines(protocol: Extract<ExperimentBox, { type: "protocol" }> | undefined): string[] {
  return protocol?.computeBudget ? [`- Compute budget: ${protocol.computeBudget}`] : [];
}

function renderPipeline(diagram: Diagram): string {
  const baseline = boxOf(diagram, "baseline");
  const result = boxOf(diagram, "result");
  const filled = Boolean(result && (result.value || result.interval || result.verdict));
  const status = filled ? "completed" : "not-implemented";
  const resultText = filled
    ? [result?.value, result?.interval, result?.verdict].filter(Boolean).join("; ")
    : undefined;
  const metric = boxOf(diagram, "metric");
  const experiments = [
    experimentBlock(1, baseline?.name ?? "Baseline", baseline?.current ?? "Reproduce the baseline.", "—", status, resultText),
    ...variantsOf(diagram).map((variant, index) =>
      experimentBlock(
        index + 2,
        variant.name,
        `${variant.change ?? variant.name}. Check ${metric?.primary ?? "the primary metric"}.`,
        "E1",
        status,
        resultText,
      ),
    ),
  ];
  return `${[
    `# Pipeline: ${diagram.name}`,
    "",
    "### Experiment Stage 1",
    "",
    diagram.objective ?? diagram.name,
    "",
    "#### Phase 1",
    "",
    "Baseline and variants.",
    "",
    ...experiments,
  ].join("\n")}\n`;
}

function experimentBlock(
  number: number,
  title: string,
  goals: string,
  blockedBy: string,
  status: string,
  result: string | undefined,
): string {
  return [
    `#### Experiment ${number}`,
    "",
    `**title**: ${title}`,
    `**Goals**: ${goals}`,
    `**Status**: ${status}`,
    `**Blocked by**: ${blockedBy}`,
    ...(result ? [`**Result**: ${result}`] : []),
    "",
  ].join("\n");
}
