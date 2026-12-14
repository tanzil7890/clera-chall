import "server-only";
import { Data, Duration, Effect } from "effect";
import { Surreal } from "surrealdb";
import { readServerEnv, type ServerEnv } from "./env";

/**
 * Read-only access to SurrealDB for the dashboard.
 *
 * The dashboard signs in as the VIEWER user created by `pnpm db:setup`; it
 * cannot write, whatever a query says. Every failure is one of two typed
 * errors, so the page can show a useful message instead of crashing.
 */

export class ConfigError extends Data.TaggedError("ConfigError")<{
  readonly message: string;
}> {}

export class DatabaseError extends Data.TaggedError("DatabaseError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Connecting, signing in and all queries of one page load must fit in this. */
const DEADLINE = Duration.seconds(8);

const reason = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

export const serverEnv: Effect.Effect<ServerEnv, ConfigError> = Effect.try({
  try: readServerEnv,
  catch: (cause) => new ConfigError({ message: reason(cause) }),
});

const connect = ({ surreal }: ServerEnv) =>
  Effect.tryPromise({
    try: async () => {
      const db = new Surreal();
      await db.connect(surreal.url, {
        namespace: surreal.namespace,
        database: surreal.database,
        authentication: {
          namespace: surreal.namespace,
          database: surreal.database,
          username: surreal.username,
          password: surreal.password,
        },
      });
      return db;
    },
    catch: (cause) =>
      new DatabaseError({
        message: `Cannot connect to SurrealDB at ${surreal.url}: ${reason(cause)}`,
        cause,
      }),
  });

/** Opens a connection, runs `work`, and always closes the connection again. */
export const withReadOnlyDb = <A>(
  work: (db: Surreal) => Promise<A>,
): Effect.Effect<A, ConfigError | DatabaseError> =>
  serverEnv.pipe(
    Effect.flatMap((env) =>
      Effect.acquireUseRelease(
        connect(env),
        (db) =>
          Effect.tryPromise({
            try: () => work(db),
            catch: (cause) =>
              new DatabaseError({
                message: `SurrealDB query failed: ${reason(cause)}`,
                cause,
              }),
          }),
        (db) => Effect.promise(() => db.close().then(() => undefined, () => undefined)),
      )
    ),
    Effect.timeoutFail({
      duration: DEADLINE,
      onTimeout: () =>
        new DatabaseError({
          message: `SurrealDB did not answer within ${Duration.toSeconds(DEADLINE)} s`,
        }),
    }),
  );
