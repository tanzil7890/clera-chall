import Link from "next/link";
import { countOf, fruitEmoji, fruitHref, shortFruitId } from "@/lib/format";
import type { InboxSummary } from "@/lib/types";
import { formatRelativeTime } from "@/lib/utils";

/**
 * The fruits with the most messages from the matchmaker. Each row opens that
 * fruit's page, where the messages themselves are.
 */
export function InboxList({ inboxes }: { inboxes: InboxSummary[] }) {
  if (inboxes.length === 0) {
    return (
      <p className="px-1 pt-4 text-sm text-muted">
        The matchmaker has not written to anyone yet.
      </p>
    );
  }

  return (
    <ul className="mt-3 flex flex-col gap-1">
      {inboxes.map((inbox) => (
        <li key={inbox.fruitId}>
          <Link
            href={fruitHref(inbox.fruitId)}
            prefetch={false}
            className="block rounded-lg border border-transparent px-3 py-2 transition-colors hover:bg-[var(--color-card-hover)]"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate font-mono text-sm">
                <span aria-hidden="true">{fruitEmoji(inbox.fruitType)}</span>{" "}
                {shortFruitId(inbox.fruitId)}
              </span>
              <span className="shrink-0 text-sm font-medium tabular-nums">
                {countOf(inbox.messages, "message")}
              </span>
            </div>
            <div className="mt-0.5 text-right text-xs text-muted">
              latest{" "}
              <time dateTime={inbox.latestAt}>
                {formatRelativeTime(inbox.latestAt)}
              </time>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
