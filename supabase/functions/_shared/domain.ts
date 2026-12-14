/**
 * Domain types and ports shared by every layer.
 *
 * Types only: no runtime code, no I/O, no third-party imports. The pipeline
 * depends on the interfaces below (ports); db/ and llm/ provide the
 * implementations (adapters). Swapping SurrealDB or the LLM provider means
 * writing a new adapter, not touching the pipeline.
 */
import type { Fruit, FruitAttributes, FruitType } from "./generateFruit.ts";

// ---------------------------------------------------------------------------
// Fruit
// ---------------------------------------------------------------------------

export type FruitSource = "seed" | "generated";

/** What the fruit said about itself (output of task-flow step 2). */
export interface Communication {
  attributes: string;
  preferences: string;
}

export interface NewFruit {
  fruit: Fruit;
  communication: Communication;
  source: FruitSource;
}

/** A fruit as persisted. `id` is the full record id, e.g. "fruit:abc123". */
export interface StoredFruit extends Fruit {
  id: string;
  source: FruitSource;
  communication: Communication;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/** unknown = the fruit cares, but the partner's attribute is null. */
export type CriterionOutcome = "met" | "partial" | "unmet" | "unknown";

export interface CriterionResult {
  attribute: keyof FruitAttributes;
  outcome: CriterionOutcome;
  /** 0..1 — how well this single wish is satisfied. */
  satisfaction: number;
  weight: number;
}

/** How well one fruit's preferences are satisfied by another fruit's attributes. */
export interface DirectionalScore {
  /** 0..1 — weighted mean of the criteria; 1 when there are no preferences. */
  score: number;
  criteria: CriterionResult[];
}

export interface RankedMatch {
  rank: number;
  candidate: StoredFruit;
  /** Harmonic mean of the two directional scores, 0..1. */
  mutualScore: number;
  /** Incoming fruit's preferences vs. the candidate's attributes. */
  incomingLikesCandidate: DirectionalScore;
  /** Candidate's preferences vs. the incoming fruit's attributes. */
  candidateLikesIncoming: DirectionalScore;
}

// ---------------------------------------------------------------------------
// Answering a match
// ---------------------------------------------------------------------------

/** What one fruit said to a match it was told about. An answer is final. */
export type MatchDecision = "accepted" | "declined";

/**
 * open: at least one answer is missing, and nobody has said no.
 * paired: both accepted — the two are a pear and leave the pool.
 * declined: one of them said no.
 * withdrawn: one of them became a pear with someone else first.
 */
export type MatchStatus = "open" | "paired" | "declined" | "withdrawn";

/** A pair both fruits were told about, and what they have answered so far. */
export interface MatchState {
  appleId: string;
  orangeId: string;
  mutualScore: number;
  /** When both were told; from then on each of them can answer. */
  toldAt: string;
  decisions: Record<FruitType, MatchDecision | null>;
  status: MatchStatus;
  /** When the pair stopped being open; null while it is. */
  closedAt: string | null;
}

// ---------------------------------------------------------------------------
// LLM narration
// ---------------------------------------------------------------------------

export interface NarrationInput {
  fruit: StoredFruit;
  matches: RankedMatch[];
  candidatesConsidered: number;
}

/** What the matchmaker needs to tell the best partner about the newcomer. */
export interface PartnerNarrationInput {
  /** The fruit that just arrived. */
  newcomer: StoredFruit;
  /**
   * The pairing as rankCandidates returns it, i.e. seen from the newcomer:
   * `match.candidate` is the partner being told.
   */
  match: RankedMatch;
}

export interface LlmUsage {
  /** false when the deterministic template was used instead of the model. */
  used: boolean;
  model: string | null;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  fallbackReason: string | null;
}

export interface Narration {
  message: string;
  llm: LlmUsage;
}

// ---------------------------------------------------------------------------
// Conversation log
// ---------------------------------------------------------------------------

export type MessageRole = "fruit" | "system" | "matchmaker";
export type MessageKind =
  | "attributes"
  | "preferences"
  | "stored"
  | "matching"
  | "result";

export interface ConversationMessage {
  seq: number;
  role: MessageRole;
  kind: MessageKind;
  content: string;
  /** For a matchmaker message: the fruit it is addressed to. */
  recipientId?: string;
}

export interface NewConversation {
  fruitId: string;
  candidatesConsidered: number;
  matchCount: number;
  topScore: number | null;
  /** Mean mutual score over every candidate considered; null for an empty pool. */
  poolMeanScore: number | null;
  algorithmVersion: string;
  durationMs: number;
  /** How the message to the arriving fruit was produced. */
  llm: LlmUsage;
  /** The best partner and how its message was produced; null when nobody was told. */
  partner: { fruitId: string; llm: LlmUsage } | null;
  messages: ConversationMessage[];
}

// ---------------------------------------------------------------------------
// Ports
// ---------------------------------------------------------------------------

export interface FruitStore {
  save(input: NewFruit): Promise<StoredFruit>;
  /** The pool: every fruit of this type that is not part of a pear. */
  listByType(type: FruitType): Promise<StoredFruit[]>;
}

export interface MatchStore {
  saveAll(
    incoming: StoredFruit,
    matches: RankedMatch[],
    algorithmVersion: string,
  ): Promise<void>;
}

export interface ConversationStore {
  /** Persists the conversation and its messages atomically; returns the conversation id. */
  save(input: NewConversation): Promise<string>;
}

/** What became of an attempt to store an answer. */
export type MatchWrite =
  | { kind: "applied"; state: MatchState }
  /** Someone else answered in between: read the pair again and decide again. */
  | { kind: "changed" }
  /** One of the two fruits is already part of a pear. */
  | { kind: "unavailable" };

export interface MatchResponseStore {
  /**
   * The pair of these two fruits, if both were told about it, and which of
   * the two `fruitId` is. Null when there is no such pair.
   */
  find(
    fruitId: string,
    partnerId: string,
  ): Promise<{ side: FruitType; state: MatchState } | null>;
  /**
   * Stores `next` only if the pair is still exactly as `expected` describes
   * it. When `next` is a pear, both fruits leave the pool and their other
   * open proposals are withdrawn, all or nothing.
   */
  apply(change: {
    side: FruitType;
    expected: MatchState;
    next: MatchState;
  }): Promise<MatchWrite>;
}

/** Neither method throws: implementations fall back to a deterministic message. */
export interface MatchNarrator {
  /** Tells the arriving fruit about its ranked matches. */
  narrate(input: NarrationInput): Promise<Narration>;
  /** Tells the best partner, who was already in the pool, that it was matched. */
  notifyPartner(input: PartnerNarrationInput): Promise<Narration>;
}
