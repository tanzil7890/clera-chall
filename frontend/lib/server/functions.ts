import "server-only";
import { Data, Duration, Effect } from "effect";
import type { FruitType } from "../types";
import { type ConfigError, serverEnv } from "./surreal";

/**
 * Starts a conversation by calling the edge function for the given fruit
 * type. Runs on the Next.js server, so the functions URL and key never reach
 * the browser and no CORS is involved.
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

/** The pipeline includes an LLM call with its own 30 s timeout and retries. */
const DEADLINE = Duration.seconds(90);

export interface StartedConversation {
  conversationId: string;
  fruitId: string;
  llmUsed: boolean;
}

export const startConversation = (
  type: FruitType,
): Effect.Effect<
  StartedConversation,
  ConfigError | FunctionError | FunctionUnreachable
> =>
  serverEnv.pipe(
    Effect.flatMap((env) => {
      const url = `${env.functionsUrl}/get-incoming-${type}`;
      return Effect.tryPromise({
        // Not retried: the call creates a fruit, so a retry would create two.
        try: (signal) =>
          fetch(url, {
            method: "POST",
            signal,
            cache: "no-store",
            headers: {
              "Content-Type": "application/json",
              ...(env.anonKey ? { Authorization: `Bearer ${env.anonKey}` } : {}),
            },
            body: "{}",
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
          const details = typeof body.details === "string"
            ? body.details
            : typeof body.error === "string"
            ? body.error
            : `unexpected response (${status})`;
          return Effect.fail(new FunctionError({ status, message: details }));
        }),
        Effect.timeoutFail({
          duration: DEADLINE,
          onTimeout: () =>
            new FunctionUnreachable({
              message: `The edge function did not answer within ${
                Duration.toSeconds(DEADLINE)
              } s`,
            }),
        }),
      );
    }),
  );
