import "server-only";
import { Effect } from "effect";
import {
  type DashboardPageData,
  isConversationId,
  loadDashboardPage,
} from "@/lib/server/queries";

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
