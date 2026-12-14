import "server-only";
import { Duration, Effect, Either } from "effect";
import { Surreal, Table } from "surrealdb";
import {
  createLiveHub,
  type LiveHub,
  type LiveSource,
  type SourceHandlers,
} from "../live-hub";
import {
  classifyChange,
  LIVE_FIELDS,
  LIVE_TABLES,
  type LiveEvent,
  toWebSocketUrl,
} from "../live-model";
import type { ServerEnv } from "./env";
import { type ConfigError, DatabaseError, serverEnv } from "./surreal";

/**
 * The dashboard's live connection to SurrealDB.
 *
 * It signs in as the same read-only VIEWER user as the page queries, over a
 * WebSocket, and registers one `LIVE SELECT` per watched table. What comes
 * back is classified into a `LiveEvent` (lib/live-model.ts) and handed to the
 * hub (lib/live-hub.ts), which serves every open browser tab from this one
 * connection.
 *
 * The driver's own reconnecting is switched off: the hub opens a fresh
 * connection instead, so a first connection that fails and a connection that
 * is lost later take the same, tested path.
 */

/** Connecting, signing in and registering the live queries must fit in this. */
const OPEN_DEADLINE = Duration.seconds(5);

const reason = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/** Record ids and datetimes become the strings the page queries return too. */
const plain = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? Number(item) : item),
  );

async function watch(
  { surreal }: ServerEnv,
  handlers: SourceHandlers<LiveEvent>,
  abandoned: AbortSignal,
): Promise<LiveSource> {
  const db = new Surreal();
  let closed = false;
  let watching = false;
  let droppedEarly = false;

  const close = async () => {
    if (closed) return;
    closed = true;
    await db.close().then(() => undefined, () => undefined);
  };
  // The deadline passed while this was still opening: let go of the socket.
  abandoned.addEventListener("abort", () => void close(), { once: true });

  db.subscribe("disconnected", () => {
    if (closed) return;
    if (watching) handlers.onClosed("the connection to SurrealDB was lost");
    else droppedEarly = true;
  });

  try {
    await db.connect(toWebSocketUrl(surreal.url), {
      namespace: surreal.namespace,
      database: surreal.database,
      authentication: {
        namespace: surreal.namespace,
        database: surreal.database,
        username: surreal.username,
        password: surreal.password,
      },
      reconnect: false,
    });

    for (const table of LIVE_TABLES) {
      const changes = await db.live(new Table(table)).fields(
        ...LIVE_FIELDS[table],
      );
      changes.subscribe((message) => {
        if (closed) return;
        if (message.action === "KILLED") {
          handlers.onClosed(`the live query on ${table} was ended by SurrealDB`);
          return;
        }
        const event = classifyChange(
          table,
          message.action,
          plain(message.value),
          new Date().toISOString(),
        );
        if (event) handlers.onEvent(event);
      });
    }

    if (droppedEarly) throw new Error("the connection closed while it was opening");
    watching = true;
    return { close };
  } catch (cause) {
    await close();
    throw cause;
  }
}

const openLiveSource = (
  handlers: SourceHandlers<LiveEvent>,
): Effect.Effect<LiveSource, ConfigError | DatabaseError> =>
  serverEnv.pipe(
    Effect.flatMap((env) =>
      Effect.tryPromise({
        try: (signal) => watch(env, handlers, signal),
        catch: (cause) =>
          new DatabaseError({
            message: `Cannot watch SurrealDB at ${toWebSocketUrl(env.surreal.url)}: ${reason(cause)}`,
            cause,
          }),
      })
    ),
    Effect.timeoutFail({
      duration: OPEN_DEADLINE,
      onTimeout: () =>
        new DatabaseError({
          message: `SurrealDB did not accept a live connection within ${Duration.toSeconds(OPEN_DEADLINE)} s`,
        }),
    }),
  );

// One hub per server process. It is kept on globalThis so that a hot reload in
// development reuses the open connection instead of leaking one per edit.
const shared = globalThis as typeof globalThis & {
  __matchmakingLiveHub?: LiveHub<LiveEvent>;
};

export function liveHub(): LiveHub<LiveEvent> {
  return (shared.__matchmakingLiveHub ??= createLiveHub<LiveEvent>({
    open: (handlers) =>
      Effect.runPromise(Effect.either(openLiveSource(handlers))).then(
        Either.getOrElse((error) => {
          throw new Error(error.message);
        }),
      ),
    log: (line) => console.warn(`[live] ${line}`),
  }));
}
