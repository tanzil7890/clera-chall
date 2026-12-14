import { assertEquals } from "std/assert";
import {
  classifyWriteError,
  toMatchState,
  toStoredAnswers,
} from "./responseStore.ts";

Deno.test("an edge without answers reads as an open match", () => {
  assertEquals(
    toMatchState({
      in: "fruit:apple_a",
      out: "fruit:orange_o",
      mutualScore: 0.9,
      toldAt: "2026-12-14T00:00:00Z",
    }),
    {
      appleId: "fruit:apple_a",
      orangeId: "fruit:orange_o",
      mutualScore: 0.9,
      toldAt: "2026-12-14T00:00:00Z",
      decisions: { apple: null, orange: null },
      status: "open",
      closedAt: null,
    },
  );
});

Deno.test("answers and the outcome are read from the edge", () => {
  const state = toMatchState({
    in: "fruit:apple_a",
    out: "fruit:orange_o",
    mutualScore: 1,
    toldAt: "2026-12-14T00:00:00Z",
    appleDecision: "accepted",
    orangeDecision: "accepted",
    status: "paired",
    closedAt: "2026-12-14T00:05:00Z",
  });
  assertEquals(state.decisions, { apple: "accepted", orange: "accepted" });
  assertEquals(state.status, "paired");
  assertEquals(state.closedAt, "2026-12-14T00:05:00Z");
});

Deno.test("'not yet' is stored as an absent field, not as null or 'open'", () => {
  const open = toStoredAnswers(toMatchState({
    in: "fruit:apple_a",
    out: "fruit:orange_o",
    mutualScore: 1,
    toldAt: "2026-12-14T00:00:00Z",
    appleDecision: "accepted",
  }));
  assertEquals(open, {
    apple: "accepted",
    orange: undefined,
    status: undefined,
  });
  // The schema type is option<…>: null would be rejected, undefined is NONE.
  assertEquals(Object.values(open).includes(null as never), false);
});

Deno.test("expected write failures are told apart from real ones", () => {
  // Our own guards.
  assertEquals(
    classifyWriteError(new Error("An error occurred: match:changed")),
    "changed",
  );
  assertEquals(
    classifyWriteError(new Error("An error occurred: match:unavailable")),
    "unavailable",
  );
  // What SurrealDB 4.1 says to the loser of two simultaneous commits.
  assertEquals(
    classifyWriteError(
      new Error(
        "Cannot COMMIT: Transaction conflict: Transaction write conflict. This transaction can be retried",
      ),
    ),
    "changed",
  );
  // The UNIQUE index refusing a second claim on a fruit.
  assertEquals(
    classifyWriteError(
      new Error(
        "Database index `fruit_paired_with_idx` already contains fruit:o1, with record `fruit:a1`",
      ),
    ),
    "unavailable",
  );
  // Anything else is not ours to swallow.
  assertEquals(classifyWriteError(new Error("connection reset")), null);
  assertEquals(classifyWriteError("boom"), null);
});
