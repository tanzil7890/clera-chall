/**
 * The incoming-fruit use case: task-flow steps 1–5 from the README.
 *
 * Knows nothing about HTTP, SurrealDB or the LLM provider — it talks to the
 * ports in domain.ts. That keeps it unit-testable with in-memory fakes and
 * lets the same function run from an edge function today and a Trigger.dev
 * task later.
 */
import {
  communicateAttributes,
  communicatePreferences,
  type Fruit,
  type FruitType,
  generateFruit,
} from "./generateFruit.ts";
import type {
  Communication,
  ConversationMessage,
  ConversationStore,
  FruitStore,
  LlmUsage,
  MatchNarrator,
  MatchStore,
  RankedMatch,
  StoredFruit,
} from "./domain.ts";
import { rankCandidates } from "./matching/rank.ts";
import { ALGORITHM_VERSION } from "./matching/score.ts";

export interface PipelineDeps {
  fruits: FruitStore;
  matches: MatchStore;
  conversations: ConversationStore;
  narrator: MatchNarrator;
  matchLimit: number;
  /** Injectable for tests; defaults to the random generator. */
  generate?: (type: FruitType) => Fruit;
}

export interface MatchSummary {
  rank: number;
  fruitId: string;
  mutualScore: number;
  appleToOrangeScore: number;
  orangeToAppleScore: number;
  attributes: StoredFruit["attributes"];
  breakdown: {
    incomingLikesCandidate: RankedMatch["incomingLikesCandidate"]["criteria"];
    candidateLikesIncoming: RankedMatch["candidateLikesIncoming"]["criteria"];
  };
}

export interface PipelineResult {
  /** The matchmaker's message to the fruit (LLM, or template on fallback). */
  message: string;
  conversationId: string;
  fruit: StoredFruit;
  communication: Communication;
  matches: MatchSummary[];
  llm: LlmUsage;
  /**
   * The message to the other party: the best partner is told as well. Null
   * when there is no partner to tell (empty pool, or a best score of 0).
   */
  partnerMessage: { fruitId: string; message: string; llm: LlmUsage } | null;
  meta: {
    algorithmVersion: string;
    candidatesConsidered: number;
    /** Mean mutual score over every candidate; null for an empty pool. */
    poolMeanScore: number | null;
    durationMs: number;
  };
}

function summarize(incoming: StoredFruit, match: RankedMatch): MatchSummary {
  const incomingIsApple = incoming.type === "apple";
  return {
    rank: match.rank,
    fruitId: match.candidate.id,
    mutualScore: match.mutualScore,
    appleToOrangeScore: incomingIsApple
      ? match.incomingLikesCandidate.score
      : match.candidateLikesIncoming.score,
    orangeToAppleScore: incomingIsApple
      ? match.candidateLikesIncoming.score
      : match.incomingLikesCandidate.score,
    attributes: match.candidate.attributes,
    breakdown: {
      incomingLikesCandidate: match.incomingLikesCandidate.criteria,
      candidateLikesIncoming: match.candidateLikesIncoming.criteria,
    },
  };
}

export async function processIncomingFruit(
  type: FruitType,
  deps: PipelineDeps,
): Promise<PipelineResult> {
  const startedAt = performance.now();
  const oppositeType: FruitType = type === "apple" ? "orange" : "apple";

  // Step 1: generate a new fruit instance.
  const generated = (deps.generate ?? generateFruit)(type);

  // Step 2: capture the fruit's communication.
  const communication: Communication = {
    attributes: communicateAttributes(generated),
    preferences: communicatePreferences(generated),
  };

  // Step 3: store the new fruit in SurrealDB.
  const fruit = await deps.fruits.save({
    fruit: generated,
    communication,
    source: "generated",
  });

  // Step 4: match the fruit to potential partners.
  const candidates = await deps.fruits.listByType(oppositeType);
  // Every candidate is scored and the best `matchLimit` are proposed. The
  // mean over all of them is what a random pairing would achieve: the
  // baseline that shows whether the ranking adds anything.
  const ranked = rankCandidates(fruit, candidates, {
    limit: candidates.length,
  });
  const matches = ranked.slice(0, deps.matchLimit);
  const poolMeanScore = ranked.length === 0 ? null : Math.round(
    (ranked.reduce((sum, match) => sum + match.mutualScore, 0) /
      ranked.length) * 10_000,
  ) / 10_000;
  await deps.matches.saveAll(fruit, matches, ALGORITHM_VERSION);

  // Step 5: communicate the matching results via LLM — to both parties.
  // The arriving fruit hears about its ranked matches; the best partner, who
  // was already in the pool, hears that it has been matched. A best score of
  // 0 is not a match, so nobody is told about it. The two messages do not
  // depend on each other and are written at the same time.
  const best = matches[0];
  const partnerToTell = best !== undefined && best.mutualScore > 0
    ? best
    : null;
  const [narration, partnerNarration] = await Promise.all([
    deps.narrator.narrate({
      fruit,
      matches,
      candidatesConsidered: candidates.length,
    }),
    partnerToTell
      ? deps.narrator.notifyPartner({ newcomer: fruit, match: partnerToTell })
      : Promise.resolve(null),
  ]);
  const partnerMessage = partnerToTell && partnerNarration
    ? {
      fruitId: partnerToTell.candidate.id,
      message: partnerNarration.message,
      llm: partnerNarration.llm,
    }
    : null;

  // Audit trail: what was said, in order. Feeds the conversation visualization.
  const topScore = matches[0]?.mutualScore ?? null;
  const messages: ConversationMessage[] = [
    {
      seq: 1,
      role: "fruit",
      kind: "attributes",
      content: communication.attributes,
    },
    {
      seq: 2,
      role: "fruit",
      kind: "preferences",
      content: communication.preferences,
    },
    {
      seq: 3,
      role: "system",
      kind: "stored",
      content: `Stored as ${fruit.id}.`,
    },
    {
      seq: 4,
      role: "system",
      kind: "matching",
      content: poolMeanScore === null
        ? `Compared with ${candidates.length} ${oppositeType}s; proposing ${matches.length}.`
        : `Compared with ${candidates.length} ${oppositeType}s (average compatibility ${
          Math.round(poolMeanScore * 100)
        }%); proposing ${matches.length}.`,
    },
    {
      seq: 5,
      role: "matchmaker",
      kind: "result",
      content: narration.message,
      recipientId: fruit.id,
    },
  ];
  if (partnerMessage) {
    messages.push({
      seq: 6,
      role: "matchmaker",
      kind: "result",
      content: partnerMessage.message,
      recipientId: partnerMessage.fruitId,
    });
  }
  const durationMs = Math.round(performance.now() - startedAt);
  const conversationId = await deps.conversations.save({
    fruitId: fruit.id,
    candidatesConsidered: candidates.length,
    matchCount: matches.length,
    topScore,
    poolMeanScore,
    algorithmVersion: ALGORITHM_VERSION,
    durationMs,
    llm: narration.llm,
    partner: partnerMessage
      ? { fruitId: partnerMessage.fruitId, llm: partnerMessage.llm }
      : null,
    messages,
  });

  return {
    message: narration.message,
    conversationId,
    fruit,
    communication,
    matches: matches.map((match) => summarize(fruit, match)),
    llm: narration.llm,
    partnerMessage,
    meta: {
      algorithmVersion: ALGORITHM_VERSION,
      candidatesConsidered: candidates.length,
      poolMeanScore,
      durationMs,
    },
  };
}
