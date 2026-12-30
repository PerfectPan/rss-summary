import { assembleSubscriptionEditorialFromDecoded } from "../services/evidence.js";
import type { EvidenceDocument, EvidenceIdentity, SubscriptionEditorial } from "../value-objects/evidence.js";
import { decodeSubscriptionEditorialDraft, decodeSubscriptionResearch } from "./validation.js";

export function assembleSubscriptionEditorial(
  document: EvidenceDocument,
  identity: EvidenceIdentity,
  draft?: unknown,
  research?: unknown
): SubscriptionEditorial {
  return assembleSubscriptionEditorialFromDecoded(
    document,
    identity,
    decodeSubscriptionEditorialDraft(draft),
    decodeSubscriptionResearch(research)
  );
}
