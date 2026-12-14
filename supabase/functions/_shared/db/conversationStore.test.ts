import { assertEquals, assertRejects } from "std/assert";
import {
  isWriteConflict,
  retryOnWriteConflict,
  SAVE_ATTEMPTS,
} from "./conversationStore.ts";

/** What SurrealDB 4.1 answers to the transaction that lost. */
const CONFLICT =
  "Cannot COMMIT: Transaction conflict: Transaction write conflict. This transaction can be retried";

Deno.test("SurrealDB's request to try again is recognised; other failures are not", () => {
  assertEquals(isWriteConflict(new Error(CONFLICT)), true);
  assertEquals(isWriteConflict(CONFLICT), true);
  assertEquals(
    isWriteConflict(new Error("This transaction can be retried")),
    true,
  );
  assertEquals(
    isWriteConflict(
      new Error("Found field 'toldAt', but no such field exists"),
    ),
    false,
  );
  assertEquals(isWriteConflict(new Error("no answer within 5000 ms")), false);
  assertEquals(isWriteConflict(undefined), false);
});

Deno.test("a write that goes through is run once", async () => {
  let runs = 0;
  const result = await retryOnWriteConflict(() => {
    runs++;
    return Promise.resolve("stored");
  });
  assertEquals(result, "stored");
  assertEquals(runs, 1);
});

Deno.test("a write that lost a conflict is run again until it goes through", async () => {
  let runs = 0;
  const result = await retryOnWriteConflict(() => {
    runs++;
    return runs < 3
      ? Promise.reject(new Error(CONFLICT))
      : Promise.resolve("stored");
  });
  assertEquals(result, "stored");
  assertEquals(runs, 3);
});

Deno.test("a conflict that never ends is given up on, with SurrealDB's own message", async () => {
  let runs = 0;
  await assertRejects(
    () =>
      retryOnWriteConflict(() => {
        runs++;
        return Promise.reject(new Error(CONFLICT));
      }),
    Error,
    "can be retried",
  );
  assertEquals(runs, SAVE_ATTEMPTS);
});

Deno.test("any other failure is not retried", async () => {
  let runs = 0;
  await assertRejects(
    () =>
      retryOnWriteConflict(() => {
        runs++;
        return Promise.reject(new Error("SurrealDB is unreachable"));
      }),
    Error,
    "unreachable",
  );
  assertEquals(runs, 1);
});
