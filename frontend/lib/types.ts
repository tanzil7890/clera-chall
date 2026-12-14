/**
 * Types shared by the dashboard's server and client code.
 *
 * The fruit and scoring types come straight from the edge-function sources,
 * so the dashboard cannot drift from what the pipeline writes. These are
 * type-only imports: nothing from the backend is bundled into the frontend.
 */
import type {
  FruitAttributes,
  FruitPreferences,
  FruitType,
  ShineFactor,
} from "../../supabase/functions/_shared/generateFruit.ts";
import type {
  Communication,
  CriterionOutcome,
  CriterionResult,
  FruitSource,
  MessageKind,
  MessageRole,
} from "../../supabase/functions/_shared/domain.ts";

export type {
  Communication,
  CriterionOutcome,
  CriterionResult,
  FruitAttributes,
  FruitPreferences,
  FruitSource,
  FruitType,
  MessageKind,
  MessageRole,
  ShineFactor,
};

// =============================================================================
// CONVERSATIONS
// =============================================================================

/** A fruit as the dashboard shows it. */
export interface FruitProfile {
  id: string;
  type: FruitType;
  source: FruitSource;
  attributes: FruitAttributes;
  preferences: FruitPreferences;
  communication: Communication;
}

/** One row of the conversation list. */
export interface ConversationSummary {
  id: string;
  createdAt: string;
  fruitId: string;
  fruitType: FruitType;
  matchCount: number;
  /** Mutual score of the best match, 0..1; null when nothing was proposed. */
  topScore: number | null;
  /** Mean mutual score over every candidate; null for older conversations. */
  poolMeanScore: number | null;
  llmUsed: boolean;
  durationMs: number;
}

export interface ConversationMessage {
  seq: number;
  role: MessageRole;
  kind: MessageKind;
  content: string;
  createdAt: string;
  /** For a matchmaker message: the fruit it is addressed to. */
  recipientId: string | null;
}

/** A proposed partner, seen from the fruit the conversation is about. */
export interface ConversationMatch {
  rank: number;
  partner: FruitProfile;
  mutualScore: number;
  /** How well the partner satisfies the fruit's wishes. */
  fruitLikesPartner: { score: number; criteria: CriterionResult[] };
  /** How well the fruit satisfies the partner's wishes. */
  partnerLikesFruit: { score: number; criteria: CriterionResult[] };
}

export interface ConversationLlm {
  used: boolean;
  model: string | null;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  fallbackReason: string | null;
}

/** Everything needed to draw one conversation. */
export interface ConversationDetail extends ConversationSummary {
  candidatesConsidered: number;
  algorithmVersion: string;
  fruit: FruitProfile;
  /** The matchmaker's message to the arriving fruit, and how it was produced. */
  resultMessage: string | null;
  llm: ConversationLlm;
  /**
   * The other party: the best partner, the message it was sent about the
   * match, and how that message was produced. Null when nobody else was told,
   * and for conversations from before both parties were told.
   */
  partner:
    | { fruitId: string; message: string; llm: ConversationLlm }
    | null;
  messages: ConversationMessage[];
  matches: ConversationMatch[];
}

// =============================================================================
// A FRUIT AND ITS INBOX
// =============================================================================

/** One row of "Inboxes" on the dashboard: a fruit and how much it was told. */
export interface InboxSummary {
  fruitId: string;
  fruitType: FruitType;
  messages: number;
  latestAt: string;
}

/** One message the matchmaker wrote to a fruit. */
export interface InboxEntry {
  id: string;
  createdAt: string;
  content: string;
  conversationId: string;
  /**
   * Why the fruit heard from the matchmaker: it had just arrived, or a
   * newcomer's best match turned out to be this fruit.
   */
  reason: "arrival" | "partner";
  /**
   * The other fruit. For "partner": the newcomer. For "arrival": the best
   * partner that was told at the same time, when there was one.
   */
  counterpart: { id: string; type: FruitType } | null;
  /** Mutual score of that conversation's best match; for "partner", of this pair. */
  topScore: number | null;
  /** How many partners were proposed to the fruit that arrived. */
  matchCount: number;
  /** How this message was produced. */
  llm: ConversationLlm;
}

/** A fruit's own page: who it is, and everything the matchmaker told it. */
export interface FruitInbox {
  fruit: FruitProfile & { createdAt: string };
  /** Messages addressed to this fruit, over all pages. */
  total: number;
  /** Of those: about its own arrival / as the best match of a newcomer. */
  asArrival: number;
  asPartner: number;
  pairs: {
    /** Proposed pairs this fruit is part of. */
    total: number;
    /** Pairs where a later arrival was compared with this fruit and it made the list. */
    asCandidate: number;
    /** Of those, the ones where this fruit ranked first. */
    asBestOfNewcomer: number;
    bestScore: number | null;
  };
  /** 1-based; always a page that exists. */
  page: number;
  pageCount: number;
  pageSize: number;
  /** The messages of this page, newest first. */
  entries: InboxEntry[];
}

// =============================================================================
// METRICS
// =============================================================================

export interface HistogramBucket {
  /** 0..9 — bucket i covers [i*10, (i+1)*10) percent; the last includes 100. */
  index: number;
  fromPercent: number;
  toPercent: number;
  count: number;
}

export interface TrendPoint {
  conversationId: string;
  createdAt: string;
  fruitType: FruitType;
  best: number | null;
  pool: number | null;
}

export interface WishOutcomeRow {
  attribute: keyof FruitAttributes;
  met: number;
  partial: number;
  unknown: number;
  unmet: number;
  total: number;
}

export interface TopPear {
  appleId: string;
  orangeId: string;
  mutualScore: number;
  appleToOrangeScore: number;
  orangeToAppleScore: number;
  wishesChecked: number;
  createdAt: string;
}

export interface DashboardMetrics {
  pool: {
    apples: number;
    oranges: number;
    seed: number;
    generated: number;
    total: number;
  };
  conversations: number;
  proposals: number;
  /** Conversations whose best match reached GREAT_PEAR_THRESHOLD. */
  greatPears: number;
  /** greatPears / conversations, 0..1; null without conversations. */
  greatPearRate: number | null;
  /** Conversations that ended without a single proposal. */
  unmatched: number;
  meanBestScore: number | null;
  medianBestScore: number | null;
  /** Best match vs. pool average, over the conversations that have both. */
  lift: { conversations: number; meanBest: number; meanPool: number } | null;
  /** Mean |apple→orange − orange→apple| over all proposals, 0..1. */
  meanDirectionGap: number | null;
  /** Fruits that appear in at least one proposal. */
  coverage: { matched: number; total: number };
  llm: {
    /** Arrivals whose message was written by the model / by the template. */
    narrated: number;
    template: number;
    meanLatencyMs: number | null;
    /** Tokens of every model-written message, to arrivals and to partners. */
    inputTokens: number;
    outputTokens: number;
  };
  /** The other party: best partners that were told about their match. */
  partners: { told: number; byModel: number };
  meanDurationMs: number | null;
  bestScoreHistogram: HistogramBucket[];
  /** Oldest first. */
  trend: TrendPoint[];
  wishOutcomes: WishOutcomeRow[];
  topPears: TopPear[];
}

export interface DashboardData {
  metrics: DashboardMetrics;
  conversations: ConversationSummary[];
  /** The fruits the matchmaker wrote to most. */
  inboxes: InboxSummary[];
}
