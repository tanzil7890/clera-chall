/**
 * Turns raw SurrealDB rows into the shapes the dashboard draws — pure
 * functions, no I/O, unit-tested in dashboard-model.test.ts.
 *
 * The queries that produce these rows live in lib/server/queries.ts.
 */
import {
  buildAnswerSummary,
  type RawAnswerFields,
  type RawAnswerSummary,
  toPairAnswers,
} from "./answers-model.ts";
import { ATTRIBUTE_ORDER } from "./format.ts";
import type {
  CriterionOutcome,
  CriterionResult,
  ConversationDetail,
  ConversationLlm,
  ConversationMatch,
  ConversationMessage,
  ConversationSummary,
  DashboardMetrics,
  FruitAttributes,
  FruitProfile,
  FruitType,
  HistogramBucket,
  WishOutcomeRow,
} from "./types.ts";

// =============================================================================
// RAW ROWS (what the queries return)
// =============================================================================

export interface RawSummaryRow {
  id: string;
  createdAt: string;
  fruitId: string;
  type: FruitType;
  matchCount: number;
  topScore?: number | null;
  poolMeanScore?: number | null;
  llmUsed: boolean;
  durationMs: number;
}

export interface RawMetrics {
  pool: {
    type: FruitType;
    source: "seed" | "generated";
    total: number;
    /** Fruits of this group that are part of a pear; absent before answers existed. */
    paired?: number | null;
  }[];
  conversations:
    | {
      conversations: number;
      great: number;
      unmatched: number;
      meanBest: number | null;
      medianBest: number | null;
      meanDurationMs: number | null;
    }
    | undefined;
  lift:
    | { n: number; meanBest: number | null; meanPool: number | null }
    | undefined;
  llm: {
    used: boolean;
    n: number;
    meanLatencyMs: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
  }[];
  proposals: { proposals: number; meanGap: number | null } | undefined;
  answers: Partial<RawAnswerSummary> | undefined;
  partners:
    | {
      told: number;
      byModel: number;
      inputTokens: number | null;
      outputTokens: number | null;
    }
    | undefined;
  histogram: { bucket: number; n: number }[];
  /** Newest first, as queried. */
  trend: {
    id: string;
    createdAt: string;
    type: FruitType;
    topScore?: number | null;
    poolMeanScore?: number | null;
  }[];
  outcomes: {
    attribute: keyof FruitAttributes;
    outcome: CriterionOutcome;
    n: number;
  }[];
  topPears: {
    apple: string;
    orange: string;
    mutualScore: number;
    appleToOrangeScore: number;
    orangeToAppleScore: number;
    wishes: number;
    createdAt: string;
  }[];
  matchedFruits: number;
}

export interface RawFruit {
  id: string;
  type: FruitType;
  source: "seed" | "generated";
  attributes: FruitProfile["attributes"];
  preferences: FruitProfile["preferences"];
  communication: FruitProfile["communication"];
}

export interface RawConversation {
  id: string;
  createdAt: string;
  candidatesConsidered: number;
  matchCount: number;
  topScore?: number | null;
  poolMeanScore?: number | null;
  algorithmVersion: string;
  durationMs: number;
  llm: Partial<ConversationLlm> & { used: boolean };
  /** Absent before both parties were told, and when nobody was told. */
  partner?: string | null;
  partnerLlm?: Partial<ConversationLlm> | null;
  fruit: RawFruit;
}

export interface RawMessage {
  seq: number;
  role: ConversationMessage["role"];
  kind: ConversationMessage["kind"];
  content: string;
  createdAt: string;
  recipient?: string | null;
}

export interface RawEdge extends RawAnswerFields {
  rank: number;
  mutualScore: number;
  appleToOrangeScore: number;
  orangeToAppleScore: number;
  breakdown: { apple?: CriterionResult[]; orange?: CriterionResult[] };
  apple: RawFruit;
  orange: RawFruit;
}

// =============================================================================
// HELPERS
// =============================================================================

/** SurrealDB returns NaN-ish aggregates as null and absent fields as undefined. */
export function numberOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The database omits fields that have no value; the views want explicit nulls. */
export function toLlm(
  raw: Partial<ConversationLlm> | null | undefined,
): ConversationLlm {
  return {
    used: raw?.used === true,
    model: raw?.model ?? null,
    latencyMs: numberOrNull(raw?.latencyMs),
    inputTokens: numberOrNull(raw?.inputTokens),
    outputTokens: numberOrNull(raw?.outputTokens),
    fallbackReason: raw?.fallbackReason ?? null,
  };
}

export function toProfile(fruit: RawFruit): FruitProfile {
  return {
    id: fruit.id,
    type: fruit.type,
    source: fruit.source,
    attributes: fruit.attributes,
    preferences: fruit.preferences ?? {},
    communication: fruit.communication,
  };
}

// =============================================================================
// CONVERSATIONS
// =============================================================================

export function toConversationSummary(row: RawSummaryRow): ConversationSummary {
  return {
    id: row.id,
    createdAt: row.createdAt,
    fruitId: row.fruitId,
    fruitType: row.type,
    matchCount: row.matchCount,
    topScore: numberOrNull(row.topScore),
    poolMeanScore: numberOrNull(row.poolMeanScore),
    llmUsed: row.llmUsed,
    durationMs: row.durationMs,
  };
}

/**
 * Edges are stored apple → orange whichever side arrived. Here they are turned
 * to face the fruit this conversation is about: "fruit" and "partner".
 */
export function toConversationDetail(
  conversation: RawConversation,
  messages: RawMessage[],
  edges: RawEdge[],
): ConversationDetail {
  const fruit = toProfile(conversation.fruit);
  const fruitIsApple = fruit.type === "apple";

  const matches: ConversationMatch[] = edges
    .map((edge) => {
      const appleCriteria = edge.breakdown.apple ?? [];
      const orangeCriteria = edge.breakdown.orange ?? [];
      return {
        rank: edge.rank,
        partner: toProfile(fruitIsApple ? edge.orange : edge.apple),
        mutualScore: edge.mutualScore,
        answers: toPairAnswers(edge),
        fruitLikesPartner: fruitIsApple
          ? { score: edge.appleToOrangeScore, criteria: appleCriteria }
          : { score: edge.orangeToAppleScore, criteria: orangeCriteria },
        partnerLikesFruit: fruitIsApple
          ? { score: edge.orangeToAppleScore, criteria: orangeCriteria }
          : { score: edge.appleToOrangeScore, criteria: appleCriteria },
      };
    })
    .sort((a, b) => a.rank - b.rank);

  const ordered = messages
    .map((message): ConversationMessage => ({
      seq: message.seq,
      role: message.role,
      kind: message.kind,
      content: message.content,
      createdAt: message.createdAt,
      recipientId: message.recipient ?? null,
    }))
    .sort((a, b) => a.seq - b.seq);

  // A conversation ends with one result per party that was told. Each is
  // addressed to its reader; results from before both parties were told carry
  // no address and were always meant for the arriving fruit.
  const results = ordered.filter((message) => message.kind === "result");
  const partnerId = conversation.partner ?? null;
  const toPartner = partnerId === null
    ? undefined
    : results.find((message) => message.recipientId === partnerId);
  const toFruit = results.find((message) => message.recipientId === fruit.id) ??
    results.find((message) => message.recipientId === null);

  return {
    id: conversation.id,
    createdAt: conversation.createdAt,
    fruitId: fruit.id,
    fruitType: fruit.type,
    matchCount: conversation.matchCount,
    topScore: numberOrNull(conversation.topScore),
    poolMeanScore: numberOrNull(conversation.poolMeanScore),
    llmUsed: conversation.llm.used,
    durationMs: conversation.durationMs,
    candidatesConsidered: conversation.candidatesConsidered,
    algorithmVersion: conversation.algorithmVersion,
    fruit,
    resultMessage: toFruit?.content ?? null,
    llm: toLlm(conversation.llm),
    partner: partnerId !== null && toPartner
      ? {
        fruitId: partnerId,
        message: toPartner.content,
        llm: toLlm(conversation.partnerLlm),
      }
      : null,
    messages: ordered,
    matches,
  };
}

// =============================================================================
// METRICS
// =============================================================================

/** Always ten buckets, 0–10 … 90–100, including the empty ones. */
export function buildHistogram(
  rows: { bucket: number; n: number }[],
): HistogramBucket[] {
  const counts = new Map<number, number>();
  for (const row of rows) {
    const index = Math.min(9, Math.max(0, Math.floor(row.bucket)));
    counts.set(index, (counts.get(index) ?? 0) + row.n);
  }
  return Array.from({ length: 10 }, (_, index) => ({
    index,
    fromPercent: index * 10,
    toPercent: (index + 1) * 10,
    count: counts.get(index) ?? 0,
  }));
}

/** One row per attribute that was wished for at least once, in a fixed order. */
export function buildWishOutcomes(
  rows: RawMetrics["outcomes"],
): WishOutcomeRow[] {
  const byAttribute = new Map<keyof FruitAttributes, WishOutcomeRow>();
  for (const { attribute, outcome, n } of rows) {
    const row = byAttribute.get(attribute) ??
      { attribute, met: 0, partial: 0, unknown: 0, unmet: 0, total: 0 };
    row[outcome] += n;
    row.total += n;
    byAttribute.set(attribute, row);
  }
  return ATTRIBUTE_ORDER.flatMap((attribute) => {
    const row = byAttribute.get(attribute);
    return row ? [row] : [];
  });
}

export function buildMetrics(raw: RawMetrics): DashboardMetrics {
  const sum = (rows: RawMetrics["pool"]) =>
    rows.reduce((total, row) => total + row.total, 0);
  // A fruit that is half of a pear has left the pool.
  const free = (rows: RawMetrics["pool"]) =>
    rows.reduce((total, row) => total + row.total - (row.paired ?? 0), 0);
  const apples = raw.pool.filter((row) => row.type === "apple");
  const oranges = raw.pool.filter((row) => row.type === "orange");
  const pool = {
    apples: sum(apples),
    oranges: sum(oranges),
    seed: sum(raw.pool.filter((row) => row.source === "seed")),
    generated: sum(raw.pool.filter((row) => row.source === "generated")),
    total: sum(raw.pool),
    available: {
      apples: free(apples),
      oranges: free(oranges),
      total: free(raw.pool),
    },
  };

  const conversations = raw.conversations?.conversations ?? 0;
  const greatPears = raw.conversations?.great ?? 0;

  const liftBest = numberOrNull(raw.lift?.meanBest);
  const liftPool = numberOrNull(raw.lift?.meanPool);
  const lift = raw.lift && raw.lift.n > 0 && liftBest !== null &&
      liftPool !== null
    ? { conversations: raw.lift.n, meanBest: liftBest, meanPool: liftPool }
    : null;

  const narrated = raw.llm.find((row) => row.used);
  const template = raw.llm.find((row) => !row.used);

  return {
    pool,
    conversations,
    proposals: raw.proposals?.proposals ?? 0,
    greatPears,
    greatPearRate: conversations > 0 ? greatPears / conversations : null,
    unmatched: raw.conversations?.unmatched ?? 0,
    meanBestScore: numberOrNull(raw.conversations?.meanBest),
    medianBestScore: numberOrNull(raw.conversations?.medianBest),
    lift,
    meanDirectionGap: numberOrNull(raw.proposals?.meanGap),
    coverage: { matched: raw.matchedFruits, total: pool.total },
    llm: {
      narrated: narrated?.n ?? 0,
      template: template?.n ?? 0,
      meanLatencyMs: numberOrNull(narrated?.meanLatencyMs),
      inputTokens: (narrated?.inputTokens ?? 0) +
        (raw.partners?.inputTokens ?? 0),
      outputTokens: (narrated?.outputTokens ?? 0) +
        (raw.partners?.outputTokens ?? 0),
    },
    partners: {
      told: raw.partners?.told ?? 0,
      byModel: raw.partners?.byModel ?? 0,
    },
    answers: buildAnswerSummary(raw.answers),
    meanDurationMs: numberOrNull(raw.conversations?.meanDurationMs),
    bestScoreHistogram: buildHistogram(raw.histogram),
    trend: [...raw.trend].reverse().map((row) => ({
      conversationId: row.id,
      createdAt: row.createdAt,
      fruitType: row.type,
      best: numberOrNull(row.topScore),
      pool: numberOrNull(row.poolMeanScore),
    })),
    wishOutcomes: buildWishOutcomes(raw.outcomes),
    topPears: raw.topPears.map((row) => ({
      appleId: row.apple,
      orangeId: row.orange,
      mutualScore: row.mutualScore,
      appleToOrangeScore: row.appleToOrangeScore,
      orangeToAppleScore: row.orangeToAppleScore,
      wishesChecked: row.wishes,
      createdAt: row.createdAt,
    })),
  };
}
