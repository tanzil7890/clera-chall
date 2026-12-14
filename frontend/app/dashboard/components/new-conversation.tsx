"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { fruitEmoji } from "@/lib/format";
import { useConversationStudio } from "@/lib/store";
import type { FruitType } from "@/lib/types";

/**
 * "Start a new conversation": a fruit of the chosen type arrives, the edge
 * function runs the pipeline, and the page navigates to the conversation it
 * produced. The same navigation re-reads every metric from SurrealDB.
 */
export function NewConversation() {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();
  const status = useConversationStudio((state) => state.status);
  const runningType = useConversationStudio((state) => state.runningType);
  const startConversation = useConversationStudio(
    (state) => state.startConversation,
  );
  const settle = useConversationStudio((state) => state.settle);

  const busy = status === "running" || isNavigating;

  // The "arriving" state lasts until the new conversation is on screen, not
  // just until the request returns; otherwise the previously open
  // conversation would flash back in between.
  const navigationStarted = useRef(false);
  useEffect(() => {
    if (navigationStarted.current && !isNavigating) {
      navigationStarted.current = false;
      settle();
    }
  }, [isNavigating, settle]);

  async function start(type: FruitType) {
    const conversationId = await startConversation(type);
    if (!conversationId) return;
    navigationStarted.current = true;
    startTransition(() => {
      router.push(
        `/dashboard?conversation=${encodeURIComponent(conversationId)}`,
        { scroll: false },
      );
    });
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <span className="text-xs uppercase tracking-wide text-muted">
        New conversation
      </span>
      <div className="flex gap-2">
        {(["apple", "orange"] as const).map((type) => (
          <button
            key={type}
            type="button"
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            aria-busy={status === "running" && runningType === type}
            onClick={() => start(type)}
          >
            <span aria-hidden="true">{fruitEmoji(type)}</span>{" "}
            {status === "running" && runningType === type
              ? `An ${type} is arriving…`
              : `New ${type}`}
          </button>
        ))}
      </div>
    </div>
  );
}
