import Link from "next/link";
import { fruitEmoji, formatPercent, shortFruitId } from "@/lib/format";
import type { ConversationSummary } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";

/**
 * The recent conversations, newest first. Each row is a plain link: the URL
 * names the open conversation, so it can be shared and survives a reload.
 */
export function ConversationList({
  conversations,
  activeId,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
}) {
  if (conversations.length === 0) {
    return (
      <p className="px-1 py-6 text-sm text-muted">
        No conversations yet. Start one with the buttons at the top.
      </p>
    );
  }

  return (
    <ol className="flex max-h-[38rem] flex-col gap-1 overflow-y-auto pr-1">
      {conversations.map((conversation) => {
        const active = conversation.id === activeId;
        return (
          <li key={conversation.id}>
            <Link
              href={`/dashboard?conversation=${encodeURIComponent(conversation.id)}`}
              scroll={false}
              aria-current={active ? "true" : undefined}
              className={cn(
                "block rounded-lg border px-3 py-2 transition-colors",
                active
                  ? "border-[var(--color-primary)] bg-[var(--color-card-hover)]"
                  : "border-transparent hover:bg-[var(--color-card-hover)]",
              )}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate font-mono text-sm">
                  <span aria-hidden="true">
                    {fruitEmoji(conversation.fruitType)}
                  </span>{" "}
                  {shortFruitId(conversation.fruitId)}
                </span>
                <span className="shrink-0 text-sm font-medium tabular-nums">
                  {formatPercent(conversation.topScore)}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-muted">
                <span>
                  {conversation.matchCount === 0
                    ? "no match"
                    : `best of ${conversation.matchCount}`}
                  {" · "}
                  {conversation.llmUsed ? "LLM" : "template"}
                </span>
                <time dateTime={conversation.createdAt}>
                  {formatRelativeTime(conversation.createdAt)}
                </time>
              </div>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
