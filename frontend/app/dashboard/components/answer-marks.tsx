import { decisionWord, STATUS_ICONS, STATUS_LABELS } from "@/lib/format";
import type { MatchDecision, MatchStatus } from "@/lib/types";

/**
 * One fruit's answer: an icon and a word, never colour alone. The icons are
 * the ones used for wish outcomes, so "yes" looks like "met" and "no" like
 * "not met" everywhere on the dashboard.
 */
export function DecisionMark({ decision }: { decision: MatchDecision | null }) {
  const kind = decision === "accepted"
    ? "met"
    : decision === "declined"
    ? "unmet"
    : "unknown";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" className={`outcome-icon outcome-icon--${kind}`}>
        {decision === "accepted" ? "✓" : decision === "declined" ? "✕" : "…"}
      </span>
      {decisionWord(decision)}
    </span>
  );
}

/** Where a match stands: open, a pear, declined or withdrawn. */
export function StatusChip({ status }: { status: MatchStatus }) {
  return (
    <span className="chip" data-status={status}>
      <span aria-hidden="true">{STATUS_ICONS[status]}</span>
      {STATUS_LABELS[status]}
    </span>
  );
}
