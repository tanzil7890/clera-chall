/**
 * Accept / decline: turns raw SurrealDB rows into what the dashboard shows,
 * and checks the body of an answer before it is sent on — pure functions, no
 * I/O, unit-tested in answers-model.test.ts.
 */
import { fruitKey, isFruitKey } from "./format.ts";
import type {
  DashboardMetrics,
  MatchDecision,
  MatchStatus,
  PairAnswers,
  PairView,
  ToldPair,
} from "./types.ts";

// =============================================================================
// RAW ROWS (what the queries return)
// =============================================================================

/** The answer fields of a matched_with edge. All absent until something happens. */
export interface RawAnswerFields {
  /** Absent on a proposal only the arriving fruit was shown. */
  toldAt?: string | null;
  appleDecision?: MatchDecision | null;
  orangeDecision?: MatchDecision | null;
  /** Absent while the pair is open. */
  status?: Exclude<MatchStatus, "open"> | null;
  closedAt?: string | null;
}

/** A told edge with both ends, and whom each end is a pear with today. */
export interface RawToldEdge extends RawAnswerFields {
  in: string;
  out: string;
  applePairedWith?: string | null;
  orangePairedWith?: string | null;
}

export interface RawToldPair extends RawAnswerFields {
  appleId: string;
  orangeId: string;
  mutualScore: number;
}

export type RawAnswerSummary = DashboardMetrics["answers"];

// =============================================================================
// VIEW MODELS
// =============================================================================

/** Null when the pair was never told to both fruits: nothing can be answered. */
export function toPairAnswers(raw: RawAnswerFields): PairAnswers | null {
  if (!raw.toldAt) return null;
  return {
    status: raw.status ?? "open",
    apple: raw.appleDecision ?? null,
    orange: raw.orangeDecision ?? null,
    toldAt: raw.toldAt,
    closedAt: raw.closedAt ?? null,
  };
}

export function toToldPair(row: RawToldPair): ToldPair | null {
  const answers = toPairAnswers(row);
  return answers && {
    ...answers,
    appleId: row.appleId,
    orangeId: row.orangeId,
    mutualScore: row.mutualScore,
  };
}

/**
 * The same pair, turned to face one of its two fruits. Edges point
 * apple -> orange, so the fruit is the apple exactly when it is `in`.
 */
export function toPairView(fruitId: string, edge: RawToldEdge): PairView | null {
  const answers = toPairAnswers(edge);
  if (!answers) return null;
  const isApple = edge.in === fruitId;
  const otherId = isApple ? edge.out : edge.in;
  const minePairedWith = (isApple ? edge.applePairedWith : edge.orangePairedWith) ??
    null;
  const theirsPairedWith =
    (isApple ? edge.orangePairedWith : edge.applePairedWith) ?? null;

  let withdrawnBy: PairView["withdrawnBy"] = null;
  if (answers.status === "withdrawn") {
    if (minePairedWith !== null && minePairedWith !== otherId) {
      withdrawnBy = { who: "this", pairedWithId: minePairedWith };
    } else if (theirsPairedWith !== null && theirsPairedWith !== fruitId) {
      withdrawnBy = { who: "other", pairedWithId: theirsPairedWith };
    }
  }

  return {
    status: answers.status,
    mine: isApple ? answers.apple : answers.orange,
    theirs: isApple ? answers.orange : answers.apple,
    closedAt: answers.closedAt,
    withdrawnBy,
  };
}

/** The told edge between a fruit and one counterpart, whichever is the apple. */
export function findToldEdge(
  edges: RawToldEdge[],
  fruitId: string,
  counterpartId: string,
): RawToldEdge | undefined {
  return edges.find((edge) =>
    (edge.in === fruitId && edge.out === counterpartId) ||
    (edge.out === fruitId && edge.in === counterpartId)
  );
}

const count = (value: number | null | undefined): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export function buildAnswerSummary(
  raw: Partial<RawAnswerSummary> | undefined,
): DashboardMetrics["answers"] {
  return {
    told: count(raw?.told),
    pears: count(raw?.pears),
    declined: count(raw?.declined),
    withdrawn: count(raw?.withdrawn),
    open: count(raw?.open),
    yes: count(raw?.yes),
    no: count(raw?.no),
  };
}

// =============================================================================
// THE REQUEST TO ANSWER A MATCH
// =============================================================================

export type AnswerChoice = "accept" | "decline";

export interface AnswerRequest {
  fruitId: string;
  partnerId: string;
  decision: AnswerChoice;
}

const isFruitRecordId = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith("fruit:") &&
  isFruitKey(fruitKey(value));

/**
 * Checks what the browser sent before anything is passed on to the edge
 * function: two different fruit record ids and one of the two choices.
 */
export function parseAnswerBody(
  body: unknown,
): { ok: true; request: AnswerRequest } | { ok: false; error: string } {
  const invalid = {
    ok: false as const,
    error:
      'Body must be {"fruitId": "fruit:…", "partnerId": "fruit:…", "decision": "accept" | "decline"}',
  };
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return invalid;
  }
  const { fruitId, partnerId, decision } = body as Record<string, unknown>;
  if (!isFruitRecordId(fruitId) || !isFruitRecordId(partnerId)) return invalid;
  if (fruitId === partnerId) return invalid;
  if (decision !== "accept" && decision !== "decline") return invalid;
  return { ok: true, request: { fruitId, partnerId, decision } };
}
