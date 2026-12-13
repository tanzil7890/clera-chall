import type { Fruit } from "../generateFruit.ts";
import type { RankedMatch, StoredFruit } from "../domain.ts";
import {
  DEFAULT_SCORING,
  mutualScore,
  scorePreferences,
  type ScoringConfig,
} from "./score.ts";

export interface RankOptions {
  /** Maximum number of matches to return. */
  limit: number;
  /** Pairings below this mutual score are not proposed. */
  minMutualScore?: number;
  scoring?: ScoringConfig;
}

/**
 * Scores the incoming fruit against every candidate of the opposite type and
 * returns the best `limit` pairings, best first.
 *
 * Deterministic tie-breaks, in order: the weaker direction (a balanced pair
 * beats a lopsided one), then the number of wishes actually checked (a 100%
 * backed by six wishes is stronger evidence than a 100% backed by none),
 * then the candidate id.
 */
export function rankCandidates(
  incoming: Fruit,
  candidates: StoredFruit[],
  { limit, minMutualScore = 0, scoring = DEFAULT_SCORING }: RankOptions,
): RankedMatch[] {
  type Scored = Omit<RankedMatch, "rank">;
  const weakerSide = (match: Scored) =>
    Math.min(
      match.incomingLikesCandidate.score,
      match.candidateLikesIncoming.score,
    );
  const wishesChecked = (match: Scored) =>
    match.incomingLikesCandidate.criteria.length +
    match.candidateLikesIncoming.criteria.length;

  return candidates
    .filter((candidate) => candidate.type !== incoming.type)
    .map((candidate) => {
      const incomingLikesCandidate = scorePreferences(
        incoming.preferences,
        candidate.attributes,
        scoring,
      );
      const candidateLikesIncoming = scorePreferences(
        candidate.preferences,
        incoming.attributes,
        scoring,
      );
      return {
        candidate,
        incomingLikesCandidate,
        candidateLikesIncoming,
        mutualScore: mutualScore(
          incomingLikesCandidate.score,
          candidateLikesIncoming.score,
        ),
      };
    })
    .filter((match) => match.mutualScore >= minMutualScore)
    .sort(
      (a, b) =>
        b.mutualScore - a.mutualScore ||
        weakerSide(b) - weakerSide(a) ||
        wishesChecked(b) - wishesChecked(a) ||
        a.candidate.id.localeCompare(b.candidate.id),
    )
    .slice(0, limit)
    .map((match, index) => ({ rank: index + 1, ...match }));
}
