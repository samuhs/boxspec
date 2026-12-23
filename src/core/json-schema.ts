import { z } from "zod";
import { diagramSchema } from "./diagram.js";

/**
 * The diagram format for editors and agents, derived from the definition that
 * validates it. Rules that compare elements, and checks written as a function,
 * are left out: the validation is stricter, never the other way around.
 */
export function diagramJsonSchema(): object {
  return z.toJSONSchema(diagramSchema, { target: "draft-2020-12" });
}
