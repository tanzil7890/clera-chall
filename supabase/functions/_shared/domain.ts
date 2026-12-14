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

/** Neither method throws: implementations fall back to a deterministic message. */
export interface MatchNarrator {
  /** Tells the arriving fruit about its ranked matches. */
  narrate(input: NarrationInput): Promise<Narration>;
  /** Tells the best partner, who was already in the pool, that it was matched. */
  notifyPartner(input: PartnerNarrationInput): Promise<Narration>;
}
