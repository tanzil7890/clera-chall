import { StringRecordId } from "surrealdb";
import type {
  MatchDecision,
  MatchResponseStore,
  MatchState,
  MatchStatus,
  MatchWrite,
} from "../domain.ts";
import type { Surreal } from "./client.ts";

/** The fields of a matched_with edge that describe its answers. */
export interface MatchEdgeRow {
  in: string;
  out: string;
  mutualScore: number;
  toldAt: string;
  appleDecision?: MatchDecision;
  orangeDecision?: MatchDecision;
  /** Absent while the pair is open. */
  status?: Exclude<MatchStatus, "open">;
  closedAt?: string;
}

const EDGE_FIELDS =
  "in, out, mutualScore, toldAt, appleDecision, orangeDecision, status, closedAt";

/** Edges point apple -> orange, so `in` is the apple and `out` the orange. */
export function toMatchState(row: MatchEdgeRow): MatchState {
  return {
    appleId: row.in,
    orangeId: row.out,
    mutualScore: row.mutualScore,
    toldAt: row.toldAt,
    decisions: {
      apple: row.appleDecision ?? null,
      orange: row.orangeDecision ?? null,
    },
    status: row.status ?? "open",
    closedAt: row.closedAt ?? null,
  };
}

/** The same state as the schema stores it: "not yet" is an absent field. */
export function toStoredAnswers(state: MatchState) {
  return {
    apple: state.decisions.apple ?? undefined,
    orange: state.decisions.orange ?? undefined,
    status: state.status === "open" ? undefined : state.status,
  };
}

/**
 * One of the two statements finds the edge, whichever of the fruits is the
 * apple; each is a lookup on the unique (in, out) index. Only a pair both
 * fruits were told about counts.
 */
const FIND = /* surql */ `
  RETURN array::concat(
    (SELECT ${EDGE_FIELDS} FROM matched_with
       WHERE in = $fruit AND out = $partner AND toldAt != NONE),
    (SELECT ${EDGE_FIELDS} FROM matched_with
       WHERE in = $partner AND out = $fruit AND toldAt != NONE)
  );
`;

/**
 * Compare-and-set, all or nothing. The UPDATE only matches while the pair is
 * still as the decision was made from; otherwise nothing is written and the
 * caller reads again. A pear takes both fruits out of the pool and withdraws
 * every other open proposal either of them is part of.
 */
const APPLY = /* surql */ `
  BEGIN TRANSACTION;
  LET $now = time::now();
  LET $done = (UPDATE matched_with SET
      appleDecision = $next.apple,
      orangeDecision = $next.orange,
      appleDecidedAt = IF $side = 'apple' THEN $now ELSE appleDecidedAt END,
      orangeDecidedAt = IF $side = 'orange' THEN $now ELSE orangeDecidedAt END,
      status = $next.status,
      closedAt = IF $next.status = NONE THEN NONE ELSE $now END
    WHERE in = $apple AND out = $orange AND toldAt != NONE
      AND appleDecision = $expected.apple
      AND orangeDecision = $expected.orange
      AND status = $expected.status
    RETURN AFTER);
  IF array::len($done) != 1 { THROW "match:changed" };
  IF $next.status = 'paired' {
    IF $apple.pairedWith != NONE OR $orange.pairedWith != NONE {
      THROW "match:unavailable"
    };
    UPDATE $apple SET pairedWith = $orange, pairedAt = $now RETURN NONE;
    UPDATE $orange SET pairedWith = $apple, pairedAt = $now RETURN NONE;
    UPDATE matched_with SET status = 'withdrawn', closedAt = $now
      WHERE status = NONE AND id != $done[0].id
        AND (in = $apple OR out = $orange)
      RETURN NONE;
  };
  RETURN $done[0].{ ${EDGE_FIELDS} };
  COMMIT TRANSACTION;
`;

/** Why a write did not go through, when it is one of the expected reasons. */
export function classifyWriteError(
  error: unknown,
): "changed" | "unavailable" | null {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("match:changed")) return "changed";
  if (message.includes("match:unavailable")) return "unavailable";
  // Two answers committed at the same moment: SurrealDB lets one through and
  // tells the other "This transaction can be retried".
  if (
    message.includes("Transaction conflict") ||
    message.includes("can be retried")
  ) {
    return "changed";
  }
  // The database's own guard: the UNIQUE index on fruit.pairedWith.
  if (message.includes("fruit_paired_with_idx")) return "unavailable";
  return null;
}

const isEdgeRow = (value: unknown): value is MatchEdgeRow =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  "toldAt" in value && "in" in value && "out" in value;

export function createMatchResponseStore(db: Surreal): MatchResponseStore {
  return {
    async find(fruitId, partnerId) {
      const [edges] = await db
        .query<[MatchEdgeRow[]]>(FIND, {
          fruit: new StringRecordId(fruitId),
          partner: new StringRecordId(partnerId),
        })
        .json();
      const edge = edges[0];
      if (!edge) return null;
      return {
        side: edge.in === fruitId ? "apple" : "orange",
        state: toMatchState(edge),
      };
    },

    async apply({ side, expected, next }): Promise<MatchWrite> {
      try {
        const results = await db
          .query(APPLY, {
            apple: new StringRecordId(expected.appleId),
            orange: new StringRecordId(expected.orangeId),
            side,
            expected: toStoredAnswers(expected),
            next: toStoredAnswers(next),
          })
          .json() as unknown[];
        const stored = results.findLast(isEdgeRow);
        if (!stored) {
          throw new Error("The answer was stored but could not be read back");
        }
        return { kind: "applied", state: toMatchState(stored) };
      } catch (error) {
        const reason = classifyWriteError(error);
        if (reason === null) throw error;
        return { kind: reason };
      }
    },
  };
}
