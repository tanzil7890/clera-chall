"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ATTRIBUTE_LABELS,
  ATTRIBUTE_ORDER,
  describeAttribute,
  describeAuthor,
  describeWish,
  formatDuration,
  formatPercent,
  fruitEmoji,
  fruitHref,
  OUTCOME_ICONS,
  OUTCOME_LABELS,
  percent,
  shortFruitId,
} from "@/lib/format";
import { formatUtc } from "@/lib/time";
import type {
  ConversationDetail,
  ConversationLlm,
  ConversationMatch,
  CriterionResult,
  FruitPreferences,
  FruitProfile,
  FruitType,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { DecisionMark, StatusChip } from "./answer-marks";
import { Chips } from "./chips";
import { FruitLink } from "./fruit-link";

// =============================================================================
// THE STEPS OF THE TASK FLOW
// =============================================================================

type StepId =
  | "attributes"
  | "preferences"
  | "stored"
  | "matching"
  | "result"
  | "partner";

interface Step {
  id: StepId;
  label: string;
}

/** The five steps every conversation goes through. */
const STEPS: Step[] = [
  { id: "attributes", label: "Introduces itself" },
  { id: "preferences", label: "Says what it wants" },
  { id: "stored", label: "Stored in SurrealDB" },
  { id: "matching", label: "Matched" },
  { id: "result", label: "Told the result" },
];

/** The sixth, when there is a match: the other party hears about it too. */
const PARTNER_STEP: Step = { id: "partner", label: "Partner told too" };

/** Time between two steps while a fresh conversation is replayed. */
const REPLAY_INTERVAL_MS = 700;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// =============================================================================
// SMALL PIECES
// =============================================================================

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
        <FruitLink id={partner.id} type={partner.type} className="text-sm" />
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

function StepStrip({ steps, done }: { steps: Step[]; done: number }) {
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2 text-xs">
      {steps.map((step, index) => {
        const reached = index < done;
        return (
          <li key={step.id} className="flex items-center gap-1">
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
            {index < steps.length - 1 && (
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

/** One message from the matchmaker: who it is for, and who wrote it. */
function MatchmakerMessage({
  recipient,
  note,
  llm,
  children,
}: {
  recipient: { id: string; type: FruitType };
  /** How the reader relates to this conversation, e.g. "its best match". */
  note: string;
  llm: ConversationLlm;
  children: string;
}) {
  return (
    <section className="animate-fade-in flex flex-col items-end">
      <Speaker>
        <span aria-hidden="true">🍐</span> The matchmaker to{" "}
        <FruitLink
          id={recipient.id}
          type={recipient.type}
          className="text-[var(--color-foreground)]"
        />{" "}
        ({note}) · {describeAuthor(llm)}
      </Speaker>
      <div className="bubble bubble--matchmaker">{children}</div>
    </section>
  );
}

// =============================================================================
// THE CONVERSATION
// =============================================================================

/**
 * One conversation between a fruit and the system, drawn as the exchange it
 * was: the fruit speaks twice, the system stores and matches, the matchmaker
 * answers — and, when there is a match, writes to the best partner as well.
 * A conversation created a moment ago is replayed step by step; a stored one
 * is shown whole.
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
  const { fruit, llm, partner } = conversation;
  const name = shortFruitId(fruit.id);
  const emoji = fruitEmoji(fruit.type);
  const other = fruit.type === "apple" ? "orange" : "apple";

  const steps = partner ? [...STEPS, PARTNER_STEP] : STEPS;
  const stepCount = steps.length;

  const [visible, setVisible] = useState(() =>
    replay && !prefersReducedMotion() ? 0 : stepCount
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
      if (step >= stepCount) {
        clearInterval(timer);
        onReplayed();
      }
    }, REPLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [replay, onReplayed, stepCount]);

  const contentOf = (kind: "attributes" | "preferences") =>
    conversation.messages.find((message) => message.kind === kind)?.content;
  const shown = (id: StepId) => {
    const index = steps.findIndex((step) => step.id === id);
    return index !== -1 && index < visible;
  };

  // The pair both fruits were told about, with what each has answered.
  const told = partner
    ? conversation.matches.find((match) =>
      match.partner.id === partner.fruitId
    )
    : undefined;

  const attributesText = contentOf("attributes");
  const preferencesText = contentOf("preferences");
  const resultText = conversation.resultMessage;
  const wishes = ATTRIBUTE_ORDER.flatMap((attribute) => {
    const wish = describeWish(attribute, fruit.preferences);
    return wish ? [wish] : [];
  });

  return (
    <article ref={root} className="scroll-mt-6" aria-label={`Conversation with ${name}`}>
      <header className="border-b border-[var(--color-border)] pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="font-mono text-lg font-semibold">
              <span aria-hidden="true">{emoji}</span> {name}
            </h3>
            <Link
              href={fruitHref(fruit.id)}
              prefetch={false}
              className="text-xs text-muted underline decoration-[var(--color-border)] decoration-1 underline-offset-4 hover:decoration-current"
            >
              Open its inbox
            </Link>
          </div>
          <p className="text-xs text-muted">
            <time dateTime={conversation.createdAt}>
              {formatUtc(conversation.createdAt)}
            </time>
            {" · "}whole run {formatDuration(conversation.durationMs)}
          </p>
        </div>
        <div className="mt-3">
          <StepStrip steps={steps} done={visible} />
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
          <MatchmakerMessage
            recipient={{ id: fruit.id, type: fruit.type }}
            note={`the new ${fruit.type}`}
            llm={llm}
          >
            {resultText}
          </MatchmakerMessage>
        )}

        {shown("partner") && partner && (
          <MatchmakerMessage
            recipient={{ id: partner.fruitId, type: other }}
            note="its best match"
            llm={partner.llm}
          >
            {partner.message}
          </MatchmakerMessage>
        )}

        {shown("partner") && partner && told?.answers && (
          <div
            className="rounded-lg border border-dashed border-[var(--color-border)] px-3 py-2.5 text-sm"
            data-answers={told.answers.status}
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="text-xs text-muted">What they answered</span>
              <StatusChip status={told.answers.status} />
              <span className="inline-flex items-center gap-1.5">
                <span>
                  <FruitLink id={fruit.id} type={fruit.type} />:
                </span>
                <DecisionMark
                  decision={fruit.type === "apple"
                    ? told.answers.apple
                    : told.answers.orange}
                />
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span>
                  <FruitLink id={partner.fruitId} type={other} />:
                </span>
                <DecisionMark
                  decision={other === "apple"
                    ? told.answers.apple
                    : told.answers.orange}
                />
              </span>
            </div>
            <p className="mt-2 text-xs text-muted">
              Each fruit accepts or declines on its own page. A yes from both
              makes a pear, and the two leave the pool.
            </p>
          </div>
        )}
      </div>
    </article>
  );
}
