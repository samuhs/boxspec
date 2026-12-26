import {
  diagramKindOf,
  valueOf,
  type Annotations,
  type Diagram,
  type DiagramElement,
  type ExperimentBox,
  type SharedResource,
  type System,
} from "./diagram.js";
import type { Target } from "./edit.js";
import { DEFAULT_PROTOCOL, hasDifferentProtocols, relationsWithProtocolOf } from "./protocol.js";
import {
  elementStatus,
  endName,
  endStatus,
  isContract,
  isDirectlyUsed,
  isResponsible,
  isExperimentBox,
  isSharedResource,
  isSystem,
  itemStatus,
  partAt,
  relationTitle,
  resolveRelations,
  type Item,
  type ResolvedRelation,
} from "./resolved-diagram.js";
import { joinLines, renderText } from "./text.js";

/** Something the diagram does not define yet. It never blocks the validation or the export. */
export interface OpenDecision {
  /** As Markdown, the same wherever it appears. */
  text: string;
  /** What it is about and, when a contract shows that, both sides of the contract. */
  involved: Set<DiagramElement>;
  /** Where the answer goes. */
  target: Target;
  field?: string;
  /** What the author wrote, for a question of theirs, and its place in "questions". */
  question?: { index: number; text: string };
}

/** What the decisions are about: its name in the text, and where it is. */
interface Subject {
  name: string;
  target: Target;
  involved: OpenDecision["involved"];
}

/** All of them, in the order of the diagram. */
export function listOpenDecisions(diagram: Diagram): OpenDecision[] {
  if (diagramKindOf(diagram) === "experiment") return experimentDecisions(diagram);
  const relations = resolveRelations(diagram);
  const contracts = relations.filter(isContract);
  const inElements = diagram.elements.flatMap((element) => {
    if (!isSystem(element)) {
      if (!isSharedResource(element)) return [];
      const subject: Subject = {
        name: element.name,
        target: { kind: "element", id: element.id },
        involved: new Set([element, ...sidesOf(contractsOf(element, contracts))]),
      };
      return [...undefinedFields(subject, sharedResourceFields(element)), ...authorQuestions(element, subject)];
    }
    const isExisting = elementStatus(element) === "existing";
    // Who uses an existing system sees its data, because that has no file of its own.
    const users = isExisting ? contracts.filter(({ from, to }) => [from.element, to.element].includes(element)) : [];
    const subject: Subject = {
      name: element.name,
      target: { kind: "element", id: element.id },
      involved: new Set([element, ...sidesOf(users)]),
    };
    return [
      ...undefinedFields(subject, isExisting ? {} : { stack: element.stack }),
      ...authorQuestions(element, subject),
      ...(element.items ?? []).flatMap((item) => {
        const subject: Subject = {
          name: endName({ element, item }),
          target: { kind: "element", id: item.id },
          involved: new Set([element, ...sidesOf(contractsOf(item, contracts))]),
        };
        const fields = itemFields(item, itemStatus(item, element) === "existing", isInferenceEndpoint(diagram, item));
        return [...undefinedFields(subject, fields), ...authorQuestions(item, subject)];
      }),
    ];
  });
  const inRelations = relations.flatMap((relation) => {
    const subject: Subject = {
      name: relationTitle(relation),
      target: { kind: "relation", id: relation.details.id },
      involved: new Set(sidesOf([relation])),
    };
    return [
      ...undefinedFields(subject, relationFields(relation)),
      ...differentProtocols(relation, relations, subject),
      ...authorQuestions(relation.details, subject),
    ];
  });
  return [...authorQuestions(diagram), ...inElements, ...inRelations];
}

export function renderOpenDecisions(decisions: OpenDecision[]): string {
  return joinLines(decisions.map(({ text }) => text));
}

export function involves(decision: OpenDecision, system: System, diagram?: Diagram): boolean {
  return [...decision.involved].some((element) => isResponsible(system, element, diagram));
}

/** Whether it goes to the overview: all but those that a single system's file is enough for. */
export function belongsInOverview({ involved }: OpenDecision): boolean {
  const [first, ...others] = involved;
  return !first || others.length > 0 || !isSystem(first) || elementStatus(first) === "existing";
}

/** Whether it goes to the integration text: only a relation between systems or shared resources involves several. */
export function belongsInIntegration({ involved }: OpenDecision): boolean {
  return involved.size > 1;
}

/** The fields that matter for the export, by the name it gives them. */
type Fields = Record<string, unknown>;

/** Where to fill in those that the format calls something else. */
const FIELD_NAMES: Record<string, string> = {
  "error responses": "errors",
  "destination endpoint": "to",
  "failure behavior": "onFailure",
  "model type": "modelType",
  "target cost": "targetCost",
  "input data": "inputData",
  "output artifact": "outputArtifact",
  "promotion threshold": "promotionThreshold",
  "evaluation set": "evaluationSet",
  "update frequency": "updateFrequency",
  "promotion rule": "promotionRule",
  "top k": "topK",
  "minimum effect": "minimumEffect",
  "time window": "timeWindow",
  "analysis unit": "analysisUnit",
  "leakage rules": "leakageRules",
  "decision criterion": "decisionCriterion",
  "confidence level": "confidenceLevel",
  "compute budget": "computeBudget",
  "primary direction": "primaryDirection",
  "owner or source": "source",
  "branch confirma": "verdict",
  "branch refuta": "verdict",
  "branch inconclusivo": "verdict",
};

function undefinedFields({ name: subject, target, involved }: Subject, fields: Fields): OpenDecision[] {
  return Object.entries(fields)
    .filter(([, value]) => value === undefined || (Array.isArray(value) && value.length === 0))
    .map(([name]) => ({
      text: `- ${subject}: ${name} not defined`,
      involved,
      target,
      field: FIELD_NAMES[name] ?? name,
    }));
}

/** Without a subject, they are about the whole diagram. */
function authorQuestions({ questions = [] }: Annotations, subject?: Subject): OpenDecision[] {
  const label = `Author's question${subject ? ` about ${subject.name}` : ""}`;
  const { target, involved }: Omit<Subject, "name"> = subject ?? { target: { kind: "diagram" }, involved: new Set() };
  return questions.map((text, index) => {
    return { text: renderText(label, text), involved, target, field: "questions", question: { index, text } };
  });
}

/** It also involves whoever uses the endpoint with the protocol in question. */
function differentProtocols(
  relation: ResolvedRelation,
  relations: ResolvedRelation[],
  { name, target }: Subject,
): OpenDecision[] {
  const endpoint = relation.to.item;
  if (endpoint?.type !== "endpoint" || !hasDifferentProtocols(relation)) return [];
  const own = endpoint.protocol ? `"${endpoint.protocol}"` : `"${DEFAULT_PROTOCOL}", the default,`;
  const text = `- ${name}: protocol differs, "${valueOf(relation.details.protocol)}" in the relation and ${own} in the endpoint`;
  const involved = new Set(sidesOf([relation, ...relationsWithProtocolOf(endpoint, relations)]));
  return [{ text, involved, target, field: "protocol" }];
}

/** What already exists needs only what affects who uses it. */
function isInferenceEndpoint(diagram: Diagram, item: Item): boolean {
  if (item.type !== "endpoint") return false;
  const models = new Set(
    diagram.elements.flatMap((element) =>
      isSystem(element) ? (element.items ?? []).filter((other) => other.type === "model").map(({ id }) => id) : [],
    ),
  );
  return (diagram.relations ?? []).some(
    ({ from, to }) => (from === item.id && models.has(to)) || (to === item.id && models.has(from)),
  );
}

function itemFields(item: Item, isExisting: boolean, isInference = false): Fields {
  switch (item.type) {
    case "endpoint": {
      const { input, output, errors, authentication, serving, sla, fallback } = item;
      const inference = isInference ? { serving, sla, fallback } : {};
      return isExisting
        ? { input, output, ...inference }
        : { input, output, "error responses": errors, authentication, ...inference };
    }
    case "tool": {
      const { description, input, output } = item;
      return isExisting ? { input, output } : { description, input, output };
    }
    case "database":
    case "queue":
      return isExisting ? {} : { technology: item.technology };
    case "component":
      return {};
    case "model": {
      const { task, modelType, version, input, output, latency, targetCost } = item;
      return {
        task,
        "model type": modelType,
        version,
        input,
        output,
        latency,
        "target cost": targetCost,
      };
    }
    case "training": {
      const { trigger, inputData, outputArtifact } = item;
      return { trigger, "input data": inputData, "output artifact": outputArtifact };
    }
    case "evaluation": {
      const { metric, promotionThreshold, evaluationSet } = item;
      return { metric, "promotion threshold": promotionThreshold, "evaluation set": evaluationSet };
    }
    case "monitoring": {
      const { measures, threshold, action } = item;
      return { measures, threshold, action };
    }
    case "llm": {
      const { model, parameters } = item;
      return { model, parameters };
    }
    case "prompt":
      return { version: item.version };
  }
}

function sharedResourceFields(resource: SharedResource): Fields {
  const isExisting = elementStatus(resource) === "existing";
  if (isExisting) return {};
  const owner = { owner: resource.owner };
  switch (resource.type) {
    case "database":
    case "queue":
      return { technology: resource.technology, ...owner };
    case "dataset":
      return {
        schema: resource.schema,
        "update frequency": resource.updateFrequency,
        pii: resource.pii,
        ...owner,
      };
    case "modelRegistry":
      return { stages: resource.stages, "promotion rule": resource.promotionRule, ...owner };
    case "vectorStore":
      return { embedding: resource.embedding, chunking: resource.chunking, "top k": resource.topK, ...owner };
    case "table":
      return {
        columns: resource.columns,
        ...(resource.owner === undefined && resource.source === undefined ? { "owner or source": undefined } : {}),
      };
  }
}

/** Only a relation between systems needs them. */
function relationFields(relation: ResolvedRelation): Fields {
  if (!isContract(relation)) return {};
  const { protocol, onFailure } = relation.details;
  const target = partAt(relation.to);
  return {
    // An endpoint has a protocol of its own.
    ...(target?.type === "endpoint" ? {} : { protocol }),
    ...(needsEndpoint(relation) ? { "destination endpoint": relation.details.endpoint } : {}),
    "failure behavior": onFailure,
  };
}

/**
 * Whether it should point to an endpoint and does not. A tool, a database or a
 * queue is used directly, and whoever consumes from one is not called at all.
 */
function needsEndpoint({ from, to }: ResolvedRelation): boolean {
  const source = partAt(from);
  const target = partAt(to);
  if (source && isDirectlyUsed(source)) return false;
  return (!target || target.type === "component") && endStatus(to) !== "existing";
}

/** The contracts that show the data of an item or shared resource. */
function contractsOf(part: Item | SharedResource, contracts: ResolvedRelation[]): ResolvedRelation[] {
  return contracts.filter(
    ({ from, to }) => partAt(to) === part || (isDirectlyUsed(part) && partAt(from) === part),
  );
}

function sidesOf(contracts: ResolvedRelation[]): DiagramElement[] {
  return contracts.flatMap(({ from, to }) => [from.element, to.element]);
}

const REQUIRED_EXPERIMENT_BOXES = ["hypothesis", "data", "decisionCriterion"] as const;

function experimentDecisions(diagram: Diagram): OpenDecision[] {
  const missing = REQUIRED_EXPERIMENT_BOXES.filter(
    (type) => !diagram.elements.some((element) => element.type === type),
  ).map((type) => ({
    text: `- ${diagram.name}: ${type === "decisionCriterion" ? "decision criterion" : type} not defined`,
    involved: new Set<DiagramElement>(),
    target: { kind: "diagram" as const },
    field: type,
  }));
  const inBoxes = diagram.elements.flatMap((element) => {
    if (!isExperimentBox(element)) return [];
    const subject: Subject = {
      name: element.name,
      target: { kind: "element", id: element.id },
      involved: new Set([element]),
    };
    return [...undefinedFields(subject, experimentFields(element)), ...authorQuestions(element, subject)];
  });
  return [...authorQuestions(diagram), ...missing, ...inBoxes, ...missingBranches(diagram)];
}

const BRANCH_VERDICTS = ["confirma", "refuta", "inconclusivo"] as const;

function missingBranches(diagram: Diagram): OpenDecision[] {
  const boxes = diagram.elements.filter(
    (element) => element.type === "decisionCriterion" || (element.type === "result" && resultIsFilled(element)),
  );
  return boxes.flatMap((box) => {
    const present = new Set(
      (diagram.relations ?? []).filter((relation) => relation.from === box.id && relation.verdict).map((relation) => relation.verdict),
    );
    return BRANCH_VERDICTS.filter((verdict) => !present.has(verdict)).map((verdict) => ({
      text: `- ${box.name}: branch ${verdict} not defined`,
      involved: new Set([box]),
      target: { kind: "element" as const, id: box.id },
      field: "verdict",
    }));
  });
}

function resultIsFilled(box: { type: string; value?: string; interval?: string; verdict?: string }): boolean {
  return box.type === "result" && (box.value !== undefined || box.interval !== undefined || box.verdict !== undefined);
}

function experimentFields(box: ExperimentBox): Fields {
  switch (box.type) {
    case "hypothesis":
      return { statement: box.statement, h0: box.h0, h1: box.h1, "minimum effect": box.minimumEffect };
    case "premises":
      return { premises: box.premises };
    case "data":
      return {
        source: box.source,
        "time window": box.timeWindow,
        "analysis unit": box.analysisUnit,
        target: box.target,
        split: box.split,
        "leakage rules": box.leakageRules,
      };
    case "baseline":
      return { current: box.current };
    case "variant":
      return { change: box.change };
    case "metric":
      return { primary: box.primary, "primary direction": box.primaryDirection };
    case "protocol":
      return {
        seeds: box.seeds,
        repetitions: box.repetitions,
        resampling: box.resampling,
        "confidence level": box.confidenceLevel,
        "compute budget": box.computeBudget,
      };
    case "decisionCriterion":
      return { rule: box.rule };
    case "result":
      return {};
  }
}
