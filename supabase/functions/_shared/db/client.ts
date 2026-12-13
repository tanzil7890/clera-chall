/**
 * SurrealDB connection for edge functions.
 *
 * This is the only file that knows how to reach the database. It uses the
 * HTTP engine on purpose: edge functions are short-lived and stateless, so a
 * WebSocket session would be opened and torn down on every request anyway.
 */
import { Surreal } from "surrealdb";
import type { SurrealConfig } from "../config.ts";

export type { Surreal };

/** Connecting and signing in must answer within this time. */
const CONNECT_TIMEOUT_MS = 5_000;
/** Client-side limit for each query; a hung database must not hang the request. */
const QUERY_TIMEOUT_MS = 10_000;

/** The database could not be reached or refused our credentials. */
export class DatabaseUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DatabaseUnavailableError";
  }
}

async function connect(db: Surreal, config: SurrealConfig): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`no answer within ${CONNECT_TIMEOUT_MS} ms`)),
      CONNECT_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([
      db.connect(config.url, {
        namespace: config.namespace,
        database: config.database,
        authentication: {
          namespace: config.namespace,
          database: config.database,
          username: config.username,
          password: config.password,
        },
        requestTimeout: QUERY_TIMEOUT_MS,
      }),
      deadline,
    ]);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new DatabaseUnavailableError(
      `Cannot connect to SurrealDB at ${config.url}: ${reason}`,
      { cause },
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function withDb<T>(
  config: SurrealConfig,
  work: (db: Surreal) => Promise<T>,
): Promise<T> {
  const db = new Surreal();
  try {
    await connect(db, config);
    return await work(db);
  } finally {
    await db.close();
  }
}

/**
 * A record key that starts with a letter, e.g. "apple_3f9c…" (prefix + 32 hex).
 * SurrealDB's own random ids may start with a digit, and those are rendered
 * with escape brackets ("fruit:⟨6t0z…⟩") — awkward in JSON and URLs.
 */
export function newRecordKey(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}
