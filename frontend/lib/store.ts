import { Effect } from "effect";
import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type { FruitType } from "./types";
import { ApiError, FetchError } from "./utils";

// =============================================================================
// WHAT LIVES HERE, AND WHAT DOES NOT
// =============================================================================
// Fruits, matches, conversations and metrics live in SurrealDB and reach the
// page through server components, so there is exactly one source of truth and
// nothing to keep in sync. This store only holds what exists in the browser:
// the state of a "new conversation" request, and which conversation was just
// created here (so the view can replay it step by step).
// =============================================================================

export type RequestStatus = "idle" | "running" | "error";

interface ConversationStudioState {
  status: RequestStatus;
  /** The fruit type of the request in flight. */
  runningType: FruitType | null;
  error: string | null;
  /** The conversation created by the last request from this tab. */
  freshConversationId: string | null;

  /**
   * Resolves to the new conversation id, or null when the request failed.
   * On success the status stays "running": the request is done, but the page
   * has not shown the conversation yet. `settle` ends that.
   */
  startConversation: (type: FruitType) => Promise<string | null>;
  /** Called when the page has navigated to the new conversation. */
  settle: () => void;
  /** Called once the fresh conversation has been replayed. */
  markReplayed: () => void;
  dismissError: () => void;
}

/** A conversation includes an LLM call; the server gives up after 90 s. */
const REQUEST_TIMEOUT_MS = 100_000;

/** POST /api/conversations as an Effect with typed failures. */
const requestConversation = (
  type: FruitType,
): Effect.Effect<string, FetchError | ApiError> => {
  const url = "/api/conversations";
  return Effect.tryPromise({
    try: (signal) =>
      fetch(url, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      }),
    catch: (cause) =>
      new FetchError(
        url,
        cause instanceof Error ? cause.message : "Network error",
      ),
  }).pipe(
    Effect.flatMap((response) =>
      Effect.tryPromise({
        try: async () => ({
          ok: response.ok,
          status: response.status,
          body: await response.json() as {
            conversationId?: string;
            error?: string;
          },
        }),
        catch: () =>
          new ApiError(response.status, `Unexpected answer (${response.status})`),
      })
    ),
    Effect.flatMap(({ ok, status, body }) =>
      ok && typeof body.conversationId === "string"
        ? Effect.succeed(body.conversationId)
        : Effect.fail(
          new ApiError(status, body.error ?? `Request failed (${status})`),
        )
    ),
    Effect.timeoutFail({
      duration: REQUEST_TIMEOUT_MS,
      onTimeout: () => new FetchError(url, "The request timed out"),
    }),
  );
};

export const useConversationStudio = create<ConversationStudioState>()(
  devtools(
    (set, get) => ({
      status: "idle",
      runningType: null,
      error: null,
      freshConversationId: null,

      startConversation: async (type) => {
        if (get().status === "running") return null;
        set({ status: "running", runningType: type, error: null });

        return Effect.runPromise(
          requestConversation(type).pipe(
            Effect.match({
              onSuccess: (conversationId) => {
                set({ freshConversationId: conversationId });
                return conversationId;
              },
              onFailure: (error) => {
                set({
                  status: "error",
                  runningType: null,
                  error: error.message,
                });
                return null;
              },
            }),
          ),
        );
      },

      settle: () => {
        if (get().status === "running") {
          set({ status: "idle", runningType: null });
        }
      },
      markReplayed: () => set({ freshConversationId: null }),
      dismissError: () => set({ status: "idle", error: null }),
    }),
    { name: "ConversationStudio" },
  ),
);
