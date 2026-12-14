import Link from "next/link";
import {
  ATTRIBUTE_ORDER,
  countOf,
  describeAttribute,
  describeAuthor,
  describeWish,
  formatPercent,
  fruitEmoji,
  fruitHref,
  shortFruitId,
} from "@/lib/format";
import { formatUtc } from "@/lib/time";
import type { FruitInbox, FruitType, InboxEntry } from "@/lib/types";
import { Chips } from "./chips";
import { FruitLink } from "./fruit-link";
import { StatTile } from "./kpi-row";
import { MatchAnswer } from "./match-answer";

const otherType = (type: FruitType): FruitType =>
  type === "apple" ? "orange" : "apple";

const link =
  "underline decoration-[var(--color-border)] decoration-1 underline-offset-4 hover:decoration-current";

// =============================================================================
// ONE MESSAGE
// =============================================================================

/** Why the fruit heard from the matchmaker, in one sentence. */
function Occasion({ entry, type }: { entry: InboxEntry; type: FruitType }) {
  if (entry.reason === "partner" && entry.counterpart) {
    return (
      <>
        <FruitLink id={entry.counterpart.id} type={entry.counterpart.type} />{" "}
        arrived, and this {type} was its best match
        {entry.topScore !== null && <> at {formatPercent(entry.topScore)}</>}.
      </>
    );
  }
  if (entry.matchCount === 0) {
    return <>This {type} arrived. There was no {otherType(type)} to propose.</>;
  }
  return (
    <>
      This {type} arrived and was shown{" "}
      {countOf(entry.matchCount, otherType(type))}; the best scored{" "}
      {formatPercent(entry.topScore)}.
      {entry.counterpart && (
        <>
          {" "}Its best match,{" "}
          <FruitLink id={entry.counterpart.id} type={entry.counterpart.type} />,
          was told too.
        </>
      )}
    </>
  );
}

function Entry(
  { entry, fruit }: { entry: InboxEntry; fruit: FruitInbox["fruit"] },
) {
  const { type } = fruit;
  return (
    <li className="rounded-lg border border-[var(--color-border)] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="chip text-muted">
          {entry.reason === "partner"
            ? "Best match of a newcomer"
            : "Its own arrival"}
        </span>
        <time className="text-xs text-muted" dateTime={entry.createdAt}>
          {formatUtc(entry.createdAt)}
        </time>
      </div>
      <p className="mt-2 text-sm">
        <Occasion entry={entry} type={type} />
      </p>
      <div className="bubble bubble--matchmaker mt-3">{entry.content}</div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted">
        <span>
          <span aria-hidden="true">🍐</span> The matchmaker ·{" "}
          {describeAuthor(entry.llm)}
        </span>
        <Link
          href={`/dashboard?conversation=${encodeURIComponent(entry.conversationId)}`}
          className={link}
        >
          Open the conversation →
        </Link>
      </div>
      {entry.pair && entry.counterpart && (
        <MatchAnswer
          fruit={{ id: fruit.id, type }}
          other={entry.counterpart}
          pair={entry.pair}
        />
      )}
    </li>
  );
}

// =============================================================================
// PAGES
// =============================================================================

function Pages({ inbox }: { inbox: FruitInbox }) {
  const { page, pageCount, pageSize, total } = inbox;
  if (pageCount <= 1) return null;
  const href = (target: number) =>
    target === 1
      ? fruitHref(inbox.fruit.id)
      : `${fruitHref(inbox.fruit.id)}?page=${target}`;
  const first = (page - 1) * pageSize + 1;
  const last = first + inbox.entries.length - 1;

  return (
    <nav
      aria-label="Pages of the inbox"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      {page > 1
        ? <Link href={href(page - 1)} className={link} rel="prev">← Newer</Link>
        : <span aria-hidden="true" />}
      <span className="text-muted tabular-nums">
        Messages {first}–{last} of {total} · page {page} of {pageCount}
      </span>
      {page < pageCount
        ? <Link href={href(page + 1)} className={link} rel="next">Older →</Link>
        : <span aria-hidden="true" />}
    </nav>
  );
}

// =============================================================================
// THE FRUIT'S PAGE
// =============================================================================

/**
 * One fruit: who it is, how often it was proposed, and everything the
 * matchmaker wrote to it — about its own arrival, and each time a newcomer's
 * best match turned out to be this fruit.
 */
export function FruitInboxView({ inbox }: { inbox: FruitInbox }) {
  const { fruit, pairs } = inbox;
  const other = otherType(fruit.type);
  const wishes = ATTRIBUTE_ORDER.flatMap((attribute) => {
    const wish = describeWish(attribute, fruit.preferences);
    return wish ? [wish] : [];
  });
  const untold = pairs.asBestOfNewcomer - inbox.asPartner;

  return (
    <>
      <header className="mb-8">
        <h1 className="font-mono text-2xl font-semibold tracking-tight">
          <span aria-hidden="true">{fruitEmoji(fruit.type)}</span>{" "}
          {shortFruitId(fruit.id)}
        </h1>
        <p className="mt-2 text-sm text-muted">
          <span className="break-all font-mono">{fruit.id}</span> ·{" "}
          {fruit.source === "seed"
            ? "from the seed file"
            : (
              <>
                arrived{" "}
                <time dateTime={fruit.createdAt}>
                  {formatUtc(fruit.createdAt)}
                </time>
              </>
            )}
        </p>
      </header>

      {inbox.pairedWith
        ? (
          <p
            className="mb-8 rounded-lg border border-[var(--color-pear)] px-4 py-3 text-sm"
            data-pear="true"
          >
            <span aria-hidden="true">🍐</span>{" "}
            <span className="font-semibold">A pear</span> with{" "}
            <FruitLink id={inbox.pairedWith.id} type={inbox.pairedWith.type} />
            {inbox.pairedAt && (
              <>
                {" "}since{" "}
                <time dateTime={inbox.pairedAt}>{formatUtc(inbox.pairedAt)}</time>
              </>
            )}
            . Both said yes. This {fruit.type}{" "}
            has left the pool: it is no longer proposed to new arrivals.
          </p>
        )
        : inbox.toAnswer > 0 && (
          <p
            className="mb-8 rounded-lg border border-[var(--color-border)] px-4 py-3 text-sm"
            data-to-answer={inbox.toAnswer}
          >
            <span className="font-semibold">
              {countOf(inbox.toAnswer, "match", "matches")}{" "}
              {inbox.toAnswer === 1 ? "is" : "are"} waiting for this{" "}
              {fruit.type}&apos;s answer.
            </span>{" "}
            Accept or decline in the inbox below.
          </p>
        )}

      <dl className="mb-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <StatTile
          label="Messages from the matchmaker"
          value={inbox.total.toLocaleString("en-US")}
          note={inbox.total === 0
            ? `Nobody has written to this ${fruit.type} yet.`
            : fruit.source === "seed"
            ? `${inbox.asPartner} as the best match of a newcomer. It came from the seed file, so it never arrived and got no message of its own.`
            : `${inbox.asArrival} about its own arrival, ${inbox.asPartner} as the best match of a newcomer.`}
        />
        <StatTile
          label="Best match of a newcomer"
          value={pairs.asCandidate === 0
            ? "—"
            : `${pairs.asBestOfNewcomer} of ${pairs.asCandidate}`}
          note={pairs.asCandidate === 0
            ? `This ${fruit.type} has not been proposed to a later arrival yet.`
            : `It was proposed to ${countOf(pairs.asCandidate, "later arrival")} and was the best match of ${pairs.asBestOfNewcomer}. It was told about ${inbox.asPartner}.${
              untold > 0
                ? " A best match is only told since both parties are told, and only when the score is above 0."
                : ""
            }`}
        />
        <StatTile
          label="Proposed pairs"
          value={pairs.total.toLocaleString("en-US")}
          note={pairs.total === 0
            ? `This ${fruit.type} is in no proposed pair yet.`
            : `Pairs this ${fruit.type} is part of, as the newcomer or as a candidate. Best mutual score ${
              formatPercent(pairs.bestScore)
            }.`}
        />
      </dl>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <section className="card self-start" aria-labelledby="about-heading">
          <h2 id="about-heading" className="text-lg font-semibold">
            About this {fruit.type}
          </h2>

          <p className="mb-1 mt-4 text-xs text-muted">In its own words</p>
          <div className="bubble bubble--fruit">
            {fruit.communication.attributes}
          </div>
          <Chips
            items={ATTRIBUTE_ORDER.map((attribute) =>
              describeAttribute(attribute, fruit.attributes)
            )}
          />

          <p className="mb-1 mt-5 text-xs text-muted">What it is looking for</p>
          <div className="bubble bubble--fruit">
            {fruit.communication.preferences}
          </div>
          {wishes.length === 0
            ? (
              <p className="mt-2 text-xs text-muted">
                No wishes — happy with any {other}.
              </p>
            )
            : <Chips items={wishes} />}
        </section>

        <section className="card" aria-labelledby="inbox-heading">
          <h2 id="inbox-heading" className="text-lg font-semibold">Inbox</h2>
          {inbox.total === 0
            ? (
              <div className="flex min-h-[14rem] flex-col items-center justify-center text-center text-muted">
                <p className="text-4xl" aria-hidden="true">📭</p>
                <p className="mt-4 text-lg font-medium text-[var(--color-foreground)]">
                  No messages yet
                </p>
                <p className="mt-2 max-w-md text-sm">
                  The matchmaker writes to a fruit when it arrives, and again
                  each time a newcomer&apos;s best match turns out to be this
                  fruit.
                </p>
              </div>
            )
            : (
              <>
                <p className="mt-1 text-sm text-muted">
                  Everything the matchmaker wrote to this {fruit.type}, newest
                  first.
                </p>
                <ol className="mt-4 flex flex-col gap-3">
                  {inbox.entries.map((entry) => (
                    <Entry key={entry.id} entry={entry} fruit={fruit} />
                  ))}
                </ol>
                <Pages inbox={inbox} />
              </>
            )}
        </section>
      </div>
    </>
  );
}
