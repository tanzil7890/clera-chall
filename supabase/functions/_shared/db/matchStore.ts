import { StringRecordId } from "surrealdb";
import type { MatchStore, RankedMatch, StoredFruit } from "../domain.ts";
import type { Surreal } from "./client.ts";

/**
 * Edges always point apple -> orange, whichever side arrived last, so
 * "all matches of an apple" and "all matches of an orange" are each a single
 * graph hop (->matched_with / <-matched_with).
 */
export function toMatchEdge(
  incoming: StoredFruit,
  match: RankedMatch,
  algorithmVersion: string,
) {
  const incomingIsApple = incoming.type === "apple";
  const apple = incomingIsApple ? incoming : match.candidate;
  const orange = incomingIsApple ? match.candidate : incoming;
  const appleScore = incomingIsApple
    ? match.incomingLikesCandidate
    : match.candidateLikesIncoming;
  const orangeScore = incomingIsApple
    ? match.candidateLikesIncoming
    : match.incomingLikesCandidate;
  return {
    in: new StringRecordId(apple.id),
    out: new StringRecordId(orange.id),
    // Position in the list shown to the fruit named by `initiatedBy`.
    rank: match.rank,
    mutualScore: match.mutualScore,
    appleToOrangeScore: appleScore.score,
    orangeToAppleScore: orangeScore.score,
    initiatedBy: incoming.type,
    algorithmVersion,
    breakdown: { apple: appleScore.criteria, orange: orangeScore.criteria },
  };
}

export function createMatchStore(db: Surreal): MatchStore {
  return {
    async saveAll(incoming, matches, algorithmVersion): Promise<void> {
      if (matches.length === 0) return;
      // One statement, so all-or-nothing. IGNORE makes it idempotent: if two
      // fruits arrive at the same moment and both propose the same pair, the
      // unique (in, out) index keeps one edge instead of failing a request.
      await db.query("INSERT RELATION IGNORE INTO matched_with $edges", {
        edges: matches.map((match) =>
          toMatchEdge(incoming, match, algorithmVersion)
        ),
      });
    },
  };
}
