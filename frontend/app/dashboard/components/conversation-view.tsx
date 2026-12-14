"use client";

import { useEffect, useRef, useState } from "react";
import {
  ATTRIBUTE_LABELS,
  ATTRIBUTE_ORDER,
  describeAttribute,
  describeWish,
  formatDuration,
  formatPercent,
  fruitEmoji,
  OUTCOME_ICONS,
  OUTCOME_LABELS,
  percent,
  shortFruitId,
} from "@/lib/format";
import { formatUtc } from "@/lib/time";
import type {
  ConversationDetail,
  ConversationMatch,
  CriterionResult,
  FruitPreferences,
  FruitProfile,
  MessageKind,
} from "@/lib/types";
import { cn } from "@/lib/utils";

// =============================================================================
// THE FIVE STEPS OF THE TASK FLOW
// =============================================================================

const STEPS: { kind: MessageKind; label: string }[] = [
  { kind: "attributes", label: "Introduces itself" },
  { kind: "preferences", label: "Says what it wants" },
  { kind: "stored", label: "Stored in SurrealDB" },
  { kind: "matching", label: "Matched" },
  { kind: "result", label: "Told the result" },
];

/** Time between two steps while a fresh conversation is replayed. */
const REPLAY_INTERVAL_MS = 700;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// =============================================================================
// SMALL PIECES
// =============================================================================

function Chips({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {items.map((item) => <li key={item} className="chip text-muted">{item}</li>)}
    </ul>
  );
}

/** One wish with its outcome: icon and words, never colour alone. */
function WishChip({
  criterion,
  preferences,
}: {
  criterion: CriterionResult;
  preferences: FruitPreferences;
}) {
  const wish = describeWish(criterion.attribute, preferences) ??
    ATTRIBUTE_LABELS[criterion.attribute].toLowerCase();
  const outcome = OUTCOME_LABELS[criterion.outcome];
  return (
    <li
      className="chip"
      title={`${outcome} (${percent(criterion.satisfaction)}% satisfied, weight ${criterion.weight})`}
    >
      <span
        aria-hidden="true"
        className={`outcome-icon outcome-icon--${criterion.outcome}`}
      >
        {OUTCOME_ICONS[criterion.outcome]}
      </span>
      {wish}
      <span className="sr-only">: {outcome}</span>
    </li>
  );
}

function WishList({
  title,
  criteria,
  preferences,
}: {
  title: string;
  criteria: CriterionResult[];
  preferences: FruitPreferences;
}) {
  return (
    <div>
      <p className="text-xs text-muted">{title}</p>
      {criteria.length === 0
        ? <p className="mt-1 text-xs text-muted">No wishes — happy with anyone.</p>
        : (
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {criteria.map((criterion) => (
              <WishChip
                key={criterion.attribute}
                criterion={criterion}
                preferences={preferences}
              />
            ))}
          </ul>
        )}
    </div>
  );
}

function OutcomeLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {(["met", "partial", "unknown", "unmet"] as const).map((outcome) => (
        <li key={outcome} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`outcome-icon outcome-icon--${outcome}`}
          >
            {OUTCOME_ICONS[outcome]}
          </span>
          {OUTCOME_LABELS[outcome]}
        </li>
      ))}
    </ul>
  );
}

/** A proposed partner: the mutual score as a bar, both directions, every wish. */
function MatchRow({
  match,
  fruit,
}: {
  match: ConversationMatch;
  fruit: FruitProfile;
}) {
  const { partner } = match;
  const score = percent(match.mutualScore);
  return (
    <li className="rounded-lg border border-[var(--color-border)] p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-6 text-sm text-muted tabular-nums">#{match.rank}</span>
        <span className="font-mono text-sm">
          <span aria-hidden="true">{fruitEmoji(partner.type)}</span>{" "}
          {shortFruitId(partner.id)}
        </span>
        <div
          className="flex min-w-[10rem] flex-1 items-center gap-2"
          role="img"
          aria-label={`Mutual compatibility ${score}%`}
        >
          <div className="h-2 flex-1 overflow-hidden rounded-r bg-[var(--viz-track)]">
            <div
              className="h-full rounded-r bg-[var(--viz-series)]"
              style={{ width: `${score}%` }}
            />
          </div>
          <span className="w-11 text-right text-sm font-semibold tabular-nums">
            {score}%
          </span>
        </div>
      </div>

      <p className="mt-2 text-xs text-muted">
        Partner meets{" "}
        <span className="font-medium text-[var(--color-foreground)]">
          {formatPercent(match.fruitLikesPartner.score)}
        </span>{" "}
        of this {fruit.type}&apos;s wishes · this {fruit.type} meets{" "}
        <span className="font-medium text-[var(--color-foreground)]">
          {formatPercent(match.partnerLikesFruit.score)}
        </span>{" "}
        of the partner&apos;s
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <WishList
          title={`What this ${fruit.type} wanted`}
          criteria={match.fruitLikesPartner.criteria}
          preferences={fruit.preferences}
        />
        <WishList
          title={`What the ${partner.type} wanted`}
          criteria={match.partnerLikesFruit.criteria}
          preferences={partner.preferences}
        />
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted">
          About this {partner.type}
        </summary>
        <Chips
          items={ATTRIBUTE_ORDER.map((attribute) =>
            describeAttribute(attribute, partner.attributes)
          )}
        />
        <p className="mt-2 text-sm text-muted">
          “{partner.communication.attributes}”
        </p>
      </details>
    </li>
  );
}

function StepStrip({ done }: { done: number }) {
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2 text-xs">
      {STEPS.map((step, index) => {
        const reached = index < done;
        return (
          <li key={step.kind} className="flex items-center gap-1">
            <span
              className={cn(
                "flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold",
                reached
                  ? "bg-[var(--viz-series)] text-white"
                  : "border border-[var(--color-border)] text-muted",
              )}
            >
              {index + 1}
            </span>
            <span className={reached ? undefined : "text-muted"}>{step.label}</span>
            {index < STEPS.length - 1 && (
              <span aria-hidden="true" className="mx-1 text-muted">→</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Speaker({ children }: { children: React.ReactNode }) {
  return <p className="mb-1 text-xs text-muted">{children}</p>;
}

// =============================================================================
// THE CONVERSATION
// =============================================================================

/**
 * One conversation between a fruit and the system, drawn as the exchange it
 * was: the fruit speaks twice, the system stores and matches, the matchmaker
 * answers. A conversation created a moment ago is replayed step by step; a
 * stored one is shown whole.
 */
export function ConversationView({
  conversation,
  replay,
  onReplayed,
}: {
  conversation: ConversationDetail;
  replay: boolean;
  onReplayed: () => void;
}) {
  const { fruit, llm } = conversation;
  const name = shortFruitId(fruit.id);
  const emoji = fruitEmoji(fruit.type);
  const other = fruit.type === "apple" ? "orange" : "apple";

  const [visible, setVisible] = useState(() =>
    replay && !prefersReducedMotion() ? 0 : STEPS.length
  );
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!replay) return;
    root.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (prefersReducedMotion()) {
      onReplayed();
      return;
    }
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      setVisible(step);
      if (step >= STEPS.length) {
        clearInterval(timer);
        onReplayed();
      }
    }, REPLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [replay, onReplayed]);

  const contentOf = (kind: MessageKind) =>
    conversation.messages.find((message) => message.kind === kind)?.content;
  const shown = (kind: MessageKind) =>
    STEPS.findIndex((step) => step.kind === kind) < visible;

  const attributesText = contentOf("attributes");
  const preferencesText = contentOf("preferences");
  const resultText = contentOf("result");
  const wishes = ATTRIBUTE_ORDER.flatMap((attribute) => {
    const wish = describeWish(attribute, fruit.preferences);
    return wish ? [wish] : [];
  });

  return (
    <article ref={root} className="scroll-mt-6" aria-label={`Conversation with ${name}`}>
      <header className="border-b border-[var(--color-border)] pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-mono text-lg font-semibold">
            <span aria-hidden="true">{emoji}</span> {name}
          </h3>
          <p className="text-xs text-muted">
            <time dateTime={conversation.createdAt}>
              {formatUtc(conversation.createdAt)}
            </time>
            {" · "}whole run {formatDuration(conversation.durationMs)}
          </p>
        </div>
        <div className="mt-3">
          <StepStrip done={visible} />
        </div>
      </header>

      <div className="mt-5 flex flex-col gap-5" aria-live="polite">
        {shown("attributes") && attributesText && (
          <section className="animate-fade-in">
            <Speaker>{emoji} The {fruit.type} · about itself</Speaker>
            <div className="bubble bubble--fruit">{attributesText}</div>
            <details className="mt-2 max-w-2xl">
              <summary className="cursor-pointer text-xs text-muted">
                What the system recorded
              </summary>
              <Chips
                items={ATTRIBUTE_ORDER.map((attribute) =>
                  describeAttribute(attribute, fruit.attributes)
                )}
              />
            </details>
          </section>
        )}

        {shown("preferences") && preferencesText && (
          <section className="animate-fade-in">
            <Speaker>{emoji} The {fruit.type} · what it is looking for</Speaker>
            <div className="bubble bubble--fruit">{preferencesText}</div>
            <details className="mt-2 max-w-2xl">
              <summary className="cursor-pointer text-xs text-muted">
                What the system recorded
              </summary>
              {wishes.length === 0
                ? <p className="mt-2 text-xs text-muted">No wishes.</p>
                : <Chips items={wishes} />}
            </details>
          </section>
        )}

        {shown("stored") && (
          <section className="animate-fade-in">
            <p className="rounded-lg border border-dashed border-[var(--color-border)] px-3 py-2 text-center text-sm text-muted">
              <span aria-hidden="true">🗄️</span> System · stored in SurrealDB as{" "}
              <span className="break-all font-mono text-[var(--color-foreground)]">
                {fruit.id}
              </span>
            </p>
          </section>
        )}

        {shown("matching") && (
          <section className="animate-fade-in">
            <p className="rounded-lg border border-dashed border-[var(--color-border)] px-3 py-2 text-center text-sm text-muted">
              <span aria-hidden="true">🔎</span> System · compared with{" "}
              <span className="font-medium text-[var(--color-foreground)]">
                {conversation.candidatesConsidered} {other}s
              </span>
              {conversation.poolMeanScore !== null && (
                <>
                  {" "}· an average one scores{" "}
                  <span className="font-medium text-[var(--color-foreground)]">
                    {formatPercent(conversation.poolMeanScore)}
                  </span>
                </>
              )}
              {" "}· proposing {conversation.matches.length}
            </p>

            {conversation.matches.length > 0 && (
              <div className="mt-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted">
                    Ranked by mutual compatibility
                  </p>
                  <OutcomeLegend />
                </div>
                <ol className="flex flex-col gap-2">
                  {conversation.matches.map((match) => (
                    <MatchRow key={match.partner.id} match={match} fruit={fruit} />
                  ))}
                </ol>
              </div>
            )}
          </section>
        )}

        {shown("result") && resultText && (
          <section className="animate-fade-in flex flex-col items-end">
            <Speaker>
              <span aria-hidden="true">🍐</span> The matchmaker ·{" "}
              {llm.used
                ? `written by ${llm.model ?? "the model"} in ${
                  formatDuration(llm.latencyMs)
                }`
                : `built-in template${
                  llm.fallbackReason ? ` (${llm.fallbackReason})` : ""
                }`}
            </Speaker>
            <div className="bubble bubble--matchmaker">{resultText}</div>
          </section>
        )}
      </div>
    </article>
  );
}
