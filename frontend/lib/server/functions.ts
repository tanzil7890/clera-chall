import "server-only";
import { Data, Duration, Effect } from "effect";
import type { AnswerRequest } from "../answers-model";
import type { FruitType, MatchStatus } from "../types";
import { type ConfigError, serverEnv } from "./surreal";

/**
 * Calls to the edge functions. They run on the Next.js server, so the
 * functions URL and key never reach the browser and no CORS is involved.
 */

/** The function answered, but not with success. */
export class FunctionError extends Data.TaggedError("FunctionError")<{
  readonly status: number;
  readonly message: string;
}> {}

/** The function could not be reached or did not answer in time. */
export class FunctionUnreachable extends Data.TaggedError("FunctionUnreachable")<{
  readonly message: string;
}> {}

type CallError = ConfigError | FunctionError | FunctionUnreachable;

/** POSTs JSON to one edge function and returns its status and JSON body. */
const callFunction = (
  name: string,
  payload: unknown,
  deadline: Duration.Duration,
): Effect.Effect<{ status: number; body: Record<string, unknown> }, CallError> =>
  serverEnv.pipe(
    Effect.flatMap((env) => {
      const url = `${env.functionsUrl}/${name}`;
      return Effect.tryPromise({
        // Never retried here: whether a repeat is safe is the caller's call.
        try: (signal) =>
          fetch(url, {
            method: "POST",
            signal,
            cache: "no-store",
            headers: {
              "Content-Type": "application/json",
              ...(env.anonKey ? { Authorization: `Bearer ${env.anonKey}` } : {}),
            },
            body: JSON.stringify(payload),
          }),
        catch: (cause) =>
          new FunctionUnreachable({
            message: `Cannot reach the edge function at ${url}: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          }),
      }).pipe(
        Effect.flatMap((response) =>
          Effect.tryPromise({
            try: async () => ({
              status: response.status,
              body: await response.json() as Record<string, unknown>,
            }),
            catch: () =>
              new FunctionError({
                status: response.status,
                message: `The edge function answered ${response.status} without JSON`,
              }),
          })
        ),
        Effect.timeoutFail({
          duration: deadline,
          onTimeout: () =>
            new FunctionUnreachable({
              message: `The edge function did not answer within ${
                Duration.toSeconds(deadline)
              } s`,
            }),
        }),
      );
    }),
  );

/** What a failed call said about itself, in the error shape the functions use. */
const reasonOf = (status: number, body: Record<string, unknown>): string =>
  typeof body.details === "string"
    ? body.details
    : typeof body.error === "string"
    ? body.error
    : `unexpected response (${status})`;

// =============================================================================
// STARTING A CONVERSATION
// =============================================================================

/** The pipeline includes an LLM call with its own 30 s timeout and retries. */
const CONVERSATION_DEADLINE = Duration.seconds(90);

export interface StartedConversation {
  conversationId: string;
  fruitId: string;
  llmUsed: boolean;
}

/**
 * A fruit of the given type arrives. Not retried: the call creates a fruit,
 * so a retry would create two.
 */
export const startConversation = (
  type: FruitType,
): Effect.Effect<StartedConversation, CallError> =>
  callFunction(`get-incoming-${type}`, {}, CONVERSATION_DEADLINE).pipe(
    Effect.flatMap(({ status, body }) => {
      const fruit = body.fruit as { id?: unknown } | undefined;
      const llm = body.llm as { used?: unknown } | undefined;
      if (
        status === 200 && typeof body.conversationId === "string" &&
        typeof fruit?.id === "string"
      ) {
        return Effect.succeed({
          conversationId: body.conversationId,
          fruitId: fruit.id,
          llmUsed: llm?.used === true,
        });
      }
      return Effect.fail(
        new FunctionError({ status, message: reasonOf(status, body) }),
      );
    }),
  );

// =============================================================================
// ANSWERING A MATCH
// =============================================================================

/** The match can no longer take this answer; `reason` says why. */
export class MatchConflict extends Data.TaggedError("MatchConflict")<{
  readonly reason: string;
  readonly message: string;
}> {}

/** No model is involved: reading the pair and one write. */
const ANSWER_DEADLINE = Duration.seconds(15);

export interface AnsweredMatch {
  /** False when the fruit had already given this answer. */
  changed: boolean;
  status: MatchStatus;
}

const STATUSES: readonly MatchStatus[] = [
  "open",
  "paired",
  "declined",
  "withdrawn",
];

/** A fruit accepts or declines a match both fruits were told about. */
export const answerMatch = (
  request: AnswerRequest,
): Effect.Effect<AnsweredMatch, CallError | MatchConflict> =>
  callFunction("respond-to-match", request, ANSWER_DEADLINE).pipe(
    Effect.flatMap(
      ({ status, body }): Effect.Effect<
        AnsweredMatch,
        FunctionError | MatchConflict
      > => {
        const match = body.match as { status?: unknown } | undefined;
        const matchStatus = STATUSES.find((known) => known === match?.status);
        if (status === 200 && matchStatus) {
          return Effect.succeed({
            changed: body.changed === true,
            status: matchStatus,
          });
        }
        if (status === 409) {
          return Effect.fail(
            new MatchConflict({
              reason: typeof body.reason === "string" ? body.reason : "closed",
              message: reasonOf(status, body),
            }),
          );
        }
        return Effect.fail(
          new FunctionError({ status, message: reasonOf(status, body) }),
        );
      },
    ),
  );
