/**
 * What an answer does to a match — pure, no I/O.
 *
 * Two fruits were told about each other. Each may accept or decline, once.
 * A match needs a yes from both; a single no closes it.
 */
import type { FruitType } from "../generateFruit.ts";
import type { MatchDecision, MatchState } from "../domain.ts";

export type DecisionOutcome =
  /** The answer is new and allowed: this is the state to store. */
  | { kind: "apply"; next: MatchState }
  /** The fruit had already given this very answer: nothing to store. */
  | { kind: "unchanged" }
  | { kind: "rejected"; reason: "already_answered" | "closed" };

const otherSide = (side: FruitType): FruitType =>
  side === "apple" ? "orange" : "apple";

export function decide(
  state: MatchState,
  side: FruitType,
  decision: MatchDecision,
): DecisionOutcome {
  const own = state.decisions[side];
  // Repeating an answer is harmless, so a retried request succeeds.
  if (own === decision) return { kind: "unchanged" };
  if (state.status !== "open") return { kind: "rejected", reason: "closed" };
  if (own !== null) return { kind: "rejected", reason: "already_answered" };

  const decisions = { ...state.decisions, [side]: decision };
  const status = decision === "declined"
    ? "declined"
    : decisions[otherSide(side)] === "accepted"
    ? "paired"
    : "open";
  return { kind: "apply", next: { ...state, decisions, status } };
}
