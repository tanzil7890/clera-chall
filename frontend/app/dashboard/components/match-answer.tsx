"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AnswerChoice } from "@/lib/answers-model";
import { shortFruitId } from "@/lib/format";
import { formatUtc } from "@/lib/time";
import type { FruitType, PairView } from "@/lib/types";
import { DecisionMark, StatusChip } from "./answer-marks";
import { FruitLink } from "./fruit-link";

interface Party {
  id: string;
  type: FruitType;
}

/** What the current state means, in one sentence. */
function Explanation({
  pair,
  fruit,
  other,
}: {
  pair: PairView;
  fruit: Party;
  other: Party;
}) {
  const otherName = shortFruitId(other.id);
  const when = pair.closedAt ? ` on ${formatUtc(pair.closedAt)}` : "";

  if (pair.status === "paired") {
    return (
      <>
        Both said yes{when}. They are a pear and have left the pool: neither is
        proposed to anyone any more.
      </>
    );
  }
  if (pair.status === "declined") {
    return (
      <>
        {pair.mine === "declined" ? `This ${fruit.type}` : otherName}{" "}
        said no{when}. The match is closed; both stay in the pool.
      </>
    );
  }
  if (pair.status === "withdrawn") {
    const { withdrawnBy } = pair;
    if (!withdrawnBy) {
      return (
        <>
          One of the two became a pear with someone else{when}, so this match
          is closed.
        </>
      );
    }
    return (
      <>
        {withdrawnBy.who === "this" ? `This ${fruit.type}` : otherName}{" "}
        became a pear with{" "}
        <FruitLink
          id={withdrawnBy.pairedWithId}
          type={withdrawnBy.who === "this" ? other.type : fruit.type}
        />
        {when}, so this match is closed.
      </>
    );
  }
  if (pair.mine === "accepted") {
    return <>Waiting for {otherName}. Its yes makes the two a pear.</>;
  }
  if (pair.theirs === "accepted") {
    return (
      <>
        {otherName} said yes. A yes from this {fruit.type}{" "}
        makes the two a pear; a no closes the match.
      </>
    );
  }
  return <>Both were told. It takes a yes from both; one no closes the match.</>;
}

/**
 * The answers to one match, and — while this fruit has not answered an open
 * match — the two buttons to answer for it. The answer is written by the
 * server; the page is then read again from SurrealDB.
 */
export function MatchAnswer({
  fruit,
  other,
  pair,
}: {
  fruit: Party;
  other: Party;
  pair: PairView;
}) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [sending, setSending] = useState<AnswerChoice | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const canAnswer = pair.status === "open" && pair.mine === null;
  const busy = sending !== null || refreshing;

  async function answer(decision: AnswerChoice) {
    setSending(decision);
    setProblem(null);
    try {
      const response = await fetch("/api/matches/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fruitId: fruit.id,
          partnerId: other.id,
          decision,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as
          | { error?: unknown }
          | null;
        setProblem(
          typeof body?.error === "string"
            ? body.error
            : `The answer could not be stored (${response.status}).`,
        );
        // 409: the match changed under us. Show what it is now.
        if (response.status !== 409) return;
      }
      startTransition(() => router.refresh());
    } catch {
      setProblem("The dashboard server could not be reached.");
    } finally {
      setSending(null);
    }
  }

  return (
    <div
      className="mt-3 rounded-lg border border-dashed border-[var(--color-border)] px-3 py-2.5 text-sm"
      data-match-status={pair.status}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <StatusChip status={pair.status} />
        <span className="inline-flex items-center gap-1.5">
          <span>This {fruit.type}:</span>
          <DecisionMark decision={pair.mine} />
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span>
            <FruitLink id={other.id} type={other.type} />:
          </span>
          <DecisionMark decision={pair.theirs} />
        </span>
      </div>
      <p className="mt-2 text-xs text-muted">
        <Explanation pair={pair} fruit={fruit} other={other} />
      </p>

      {canAnswer && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-primary btn-sm disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            aria-busy={sending === "accept"}
            onClick={() => answer("accept")}
          >
            {sending === "accept" ? "Accepting…" : "Accept"}
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
            aria-busy={sending === "decline"}
            onClick={() => answer("decline")}
          >
            {sending === "decline" ? "Declining…" : "Decline"}
          </button>
          <span className="text-xs text-muted">
            Answers for this {fruit.type}. An answer is final.
          </span>
        </div>
      )}

      {problem && (
        <p role="alert" className="mt-2 text-xs">
          <span className="font-semibold">Not stored.</span> {problem}
        </p>
      )}
    </div>
  );
}
