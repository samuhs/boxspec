import type { ExperimentBox } from "./diagram.js";

/** The action of a branch: the destination name, plus its description when it has one. */
export function branchAction(box: ExperimentBox): string {
  const description = descriptionOf(box);
  return description ? `${box.name}: ${description}` : box.name;
}

function descriptionOf(box: ExperimentBox): string | undefined {
  switch (box.type) {
    case "hypothesis":
      return box.statement;
    case "premises":
      return box.premises?.[0]?.assumption;
    case "data":
      return box.source;
    case "baseline":
      return box.current;
    case "variant":
      return box.change;
    case "metric":
      return box.primary;
    case "protocol":
      return box.resampling;
    case "decisionCriterion":
      return box.rule;
    case "result":
      return box.value;
  }
}
