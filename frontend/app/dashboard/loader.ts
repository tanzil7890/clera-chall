import "server-only";
import { Effect } from "effect";
import { isConversationId } from "@/lib/format";
import { parsePage } from "@/lib/inbox-model";
import {
  type DashboardPageData,
  loadDashboardPage,
  loadFruitInbox,
} from "@/lib/server/queries";
import type { FruitInbox } from "@/lib/types";

/**
 * Server-side data loader for the dashboard page.
 *
 * Everything is read from SurrealDB in one connection, as a read-only user.
 * A failure is returned as data, not thrown: the page then explains what is
 * wrong and how to fix it, instead of showing a stack trace.
 */
export type DashboardLoad =
  | { ok: true; data: DashboardPageData; requestedConversationMissing: boolean }
  | { ok: false; kind: "config" | "database"; message: string };

export async function getDashboardData(
  conversationParam: string | undefined,
): Promise<DashboardLoad> {
  const conversationId = isConversationId(conversationParam)
    ? conversationParam
    : undefined;

  return Effect.runPromise(
    loadDashboardPage(conversationId).pipe(
      Effect.match({
        onSuccess: (data): DashboardLoad => ({
          ok: true,
          data,
          requestedConversationMissing: conversationParam !== undefined &&
            data.activeConversation === null,
        }),
        onFailure: (error): DashboardLoad => {
          console.error("Loading the dashboard failed:", error);
          return {
            ok: false,
            kind: error._tag === "ConfigError" ? "config" : "database",
            message: error.message,
          };
        },
      }),
    ),
  );
}

/** `data` is null when there is no such fruit. */
export type FruitInboxLoad =
  | { ok: true; data: FruitInbox | null }
  | { ok: false; kind: "config" | "database"; message: string };

/** Server-side data loader for a fruit's page; same failure rules as above. */
export async function getFruitInbox(
  key: string,
  pageParam: string | undefined,
): Promise<FruitInboxLoad> {
  return Effect.runPromise(
    loadFruitInbox(key, parsePage(pageParam)).pipe(
      Effect.match({
        onSuccess: (data): FruitInboxLoad => ({ ok: true, data }),
        onFailure: (error): FruitInboxLoad => {
          console.error("Loading a fruit's inbox failed:", error);
          return {
            ok: false,
            kind: error._tag === "ConfigError" ? "config" : "database",
            message: error.message,
          };
        },
      }),
    ),
  );
}
