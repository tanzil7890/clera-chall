"use client";

import { fruitEmoji } from "@/lib/format";
import { useConversationStudio } from "@/lib/store";
import type { ConversationDetail } from "@/lib/types";
import { ConversationView } from "./conversation-view";

/**
 * The right-hand side of the conversation section: the open conversation, or
 * what is happening instead (a request in flight, an error, nothing chosen).
 */
export function ConversationPanel({
  conversation,
  missing,
}: {
  conversation: ConversationDetail | null;
  /** The URL names a conversation that does not exist. */
  missing: boolean;
}) {
  const status = useConversationStudio((state) => state.status);
  const runningType = useConversationStudio((state) => state.runningType);
  const error = useConversationStudio((state) => state.error);
  const freshConversationId = useConversationStudio(
    (state) => state.freshConversationId,
  );
  const markReplayed = useConversationStudio((state) => state.markReplayed);
  const dismissError = useConversationStudio((state) => state.dismissError);

  return (
    <div className="min-h-[24rem]">
      {status === "error" && error && (
        <div
          role="alert"
          className="mb-4 flex items-start justify-between gap-4 rounded-lg border border-[var(--viz-negative)] px-4 py-3 text-sm"
        >
          <p>
            <span className="font-semibold">The conversation could not start.</span>{" "}
            {error}
          </p>
          <button
            type="button"
            className="shrink-0 text-xs underline"
            onClick={dismissError}
          >
            Dismiss
          </button>
        </div>
      )}

      {status === "running" && runningType
        ? (
          <div
            role="status"
            className="flex min-h-[20rem] flex-col items-center justify-center text-center"
          >
            <p className="animate-pulse-subtle text-5xl" aria-hidden="true">
              {fruitEmoji(runningType)}
            </p>
            <p className="mt-4 text-lg font-medium">
              A new {runningType} is arriving…
            </p>
            <p className="mt-2 max-w-md text-sm text-muted">
              It introduces itself, is stored in SurrealDB, compared with every{" "}
              {runningType === "apple" ? "orange" : "apple"}{" "}
              in the pool, and the matchmaker writes back. This takes a few
              seconds because a language model writes the reply.
            </p>
          </div>
        )
        : conversation
        ? (
          <ConversationView
            key={conversation.id}
            conversation={conversation}
            replay={conversation.id === freshConversationId}
            onReplayed={markReplayed}
          />
        )
        : (
          <div className="flex min-h-[20rem] flex-col items-center justify-center text-center text-muted">
            <p className="text-4xl" aria-hidden="true">🍎 💬 🍊</p>
            <p className="mt-4 text-lg font-medium text-[var(--color-foreground)]">
              {missing ? "That conversation does not exist" : "No conversation open"}
            </p>
            <p className="mt-2 max-w-md text-sm">
              Start a new conversation with the buttons at the top, or pick one
              from the list to see what was said.
            </p>
          </div>
        )}
    </div>
  );
}
