import { valueOf, type ExperimentBox, type SharedResource } from "./diagram.js";
import type { Item, ResolvedRelation } from "./resolved-diagram.js";

export const DEFAULT_PROTOCOL = "HTTP";

/** Whether a relation and the endpoint it points to declare protocols that contradict each other. */
export function hasDifferentProtocols({ details, to }: ResolvedRelation): boolean {
  const protocol = valueOf(details.protocol);
  if (!protocol || to.item?.type !== "endpoint") return false;
  return !isSameProtocol(protocol, to.item.protocol ?? DEFAULT_PROTOCOL);
}

/** The relations that contradict the protocol of an endpoint. */
export function protocolConflicts(
  item: Item | SharedResource | ExperimentBox | undefined,
  relations: ResolvedRelation[],
): ResolvedRelation[] {
  return relations.filter((relation) => relation.to.item === item && hasDifferentProtocols(relation));
}

/** The relations to an endpoint that declare no protocol, so that they have the endpoint's. */
export function relationsWithProtocolOf(item: Item | undefined, relations: ResolvedRelation[]): ResolvedRelation[] {
  return relations.filter(({ details, to }) => to.item === item && !details.protocol);
}

/**
 * Whether two protocols are the same or one only details the other: it starts
 * with all the words of the other, as "HTTP/JSON" does with "HTTP". Letter case
 * and punctuation do not matter, and HTTPS is HTTP.
 */
function isSameProtocol(one: string, other: string): boolean {
  const [short, long] = [words(one), words(other)].sort((a, b) => a.length - b.length) as [string[], string[]];
  return short.every((word, index) => word === long[index]);
}

function words(protocol: string): string[] {
  const found = protocol.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [protocol];
  return found.map((word) => (word === "https" ? "http" : word));
}
