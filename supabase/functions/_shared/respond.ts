/**
 * A fruit answers a match it was told about: accept or decline.
 *
 * Like pipeline.ts this knows no HTTP and no database: it reads the pair
 * through a port, lets matching/decision.ts say what the answer does, and
 * asks the port to store the result if the pair is still as it was read.
 */
import type { FruitType } from "./generateFruit.ts";
import type {
  MatchDecision,
  MatchResponseStore,
  MatchState,
} from "./domain.ts";
import { isFruitId } from "./ids.ts";
import { decide } from "./matching/decision.ts";

export interface RespondInput {
  /** The fruit that answers. */
  fruitId: string;
  /** The fruit it was matched with. */
  partnerId: string;
  decision: MatchDecision;
}

export type RespondResult =
  /** `changed` is false when the fruit had already given this answer. */
  | { kind: "ok"; changed: boolean; side: FruitType; match: MatchState }
  /** These two fruits were not told about a match with each other. */
  | { kind: "not_found" }
  | {
    kind: "conflict";
    reason: "already_answered" | "closed" | "unavailable";
    side: FruitType;
    match: MatchState;
  };

/** Reading and writing again when someone else answered in between. */
const MAX_ATTEMPTS = 3;

export interface RespondDeps {
  matches: MatchResponseStore;
}

export async function respondToMatch(
  input: RespondInput,
  deps: RespondDeps,
): Promise<RespondResult> {
  for (let attempt = 1;; attempt++) {
    const found = await deps.matches.find(input.fruitId, input.partnerId);
    if (!found) return { kind: "not_found" };
    const { side, state } = found;

    const outcome = decide(state, side, input.decision);
    if (outcome.kind === "unchanged") {
      return { kind: "ok", changed: false, side, match: state };
    }
    if (outcome.kind === "rejected") {
      return { kind: "conflict", reason: outcome.reason, side, match: state };
    }

    const written = await deps.matches.apply({
      side,
      expected: state,
      next: outcome.next,
    });
    if (written.kind === "applied") {
      return { kind: "ok", changed: true, side, match: written.state };
    }
    if (written.kind === "unavailable") {
      return { kind: "conflict", reason: "unavailable", side, match: state };
    }
    // "changed": the other fruit answered, or one of them became a pear,
    // between our read and our write. Look again and decide again.
    if (attempt >= MAX_ATTEMPTS) {
      throw new Error(
        `The match between ${input.fruitId} and ${input.partnerId} kept changing while it was being answered`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Request parsing
// ---------------------------------------------------------------------------

const DECISIONS: Record<string, MatchDecision> = {
  accept: "accepted",
  decline: "declined",
};

/** Checks a request body: `{ fruitId, partnerId, decision: "accept" | "decline" }`. */
export function parseRespondRequest(
  body: unknown,
): { ok: true; input: RespondInput } | { ok: false; details: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, details: "The body must be a JSON object." };
  }
  const { fruitId, partnerId, decision } = body as Record<string, unknown>;
  if (!isFruitId(fruitId)) {
    return { ok: false, details: "fruitId must be the record id of a fruit." };
  }
  if (!isFruitId(partnerId)) {
    return {
      ok: false,
      details: "partnerId must be the record id of a fruit.",
    };
  }
  if (fruitId === partnerId) {
    return { ok: false, details: "A fruit cannot be matched with itself." };
  }
  if (typeof decision !== "string" || !Object.hasOwn(DECISIONS, decision)) {
    return { ok: false, details: 'decision must be "accept" or "decline".' };
  }
  return {
    ok: true,
    input: { fruitId, partnerId, decision: DECISIONS[decision] },
  };
}
