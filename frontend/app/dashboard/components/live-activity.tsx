"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  CONNECTION_TEXT,
  describeLiveEvent,
  formatAgo,
} from "@/lib/live-model";
import { useLiveUpdates } from "@/lib/live-store";
import { FruitLink } from "./fruit-link";

/** How often "12 s ago" is brought up to date. */
const TICK_MS = 5_000;

/**
 * What happened while this page was open: arrivals, answers, pears, wherever
 * they came from (this tab, another one, a terminal). Each line arrived over
 * the live connection; the numbers below were read again when it did.
 */
export function LiveActivity() {
  const connection = useLiveUpdates((state) => state.connection);
  const feed = useLiveUpdates((state) => state.feed);
  const prune = useLiveUpdates((state) => state.prune);

  // The clock starts in the browser: the server's render has no "now" to
  // disagree with, and an empty feed needs none.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      setNow(time);
      prune(time);
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [prune]);

  return (
    <section
      className="card mb-8 py-4"
      aria-labelledby="live-heading"
      data-live-feed={feed.length}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="live-heading" className="text-sm font-semibold">
          Happening now
        </h2>
        <p className="text-xs text-muted">
          {connection === "live"
            ? "This page updates by itself: every arrival and every answer, from any tab or terminal."
            : CONNECTION_TEXT[connection].hint}
        </p>
      </div>

      {feed.length === 0
        ? (
          <p className="mt-2 text-sm text-muted">
            Nothing has happened since this page was opened. Start a
            conversation here, in another tab or with <code>curl</code>, and
            it shows up on its own.
          </p>
        )
        : (
          <ol
            className="mt-3 flex flex-col gap-2"
            aria-live="polite"
            aria-relevant="additions"
          >
            {feed.map(({ key, event }) => {
              const line = describeLiveEvent(event);
              return (
                <li
                  key={`${key}:${event.kind}`}
                  data-live-event={event.kind}
                  className="animate-fade-in flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm"
                >
                  <span aria-hidden="true" className="w-5 shrink-0 text-center">
                    {line.icon}
                  </span>
                  <span
                    className={`min-w-0 flex-1 ${
                      event.kind === "arriving" ? "animate-pulse-subtle" : ""
                    }`}
                  >
                    {line.parts.map((part, index) =>
                      typeof part === "string"
                        ? <span key={index}>{part}</span>
                        : (
                          <FruitLink
                            key={index}
                            id={part.fruitId}
                            type={part.fruitType}
                          />
                        )
                    )}
                    {line.link && (
                      <>
                        {" "}
                        <Link
                          href={line.link.href}
                          scroll={false}
                          // Loaded when asked for, like a fruit's page.
                          prefetch={false}
                          className="whitespace-nowrap text-xs font-medium underline underline-offset-4"
                        >
                          {line.link.label}
                        </Link>
                      </>
                    )}
                  </span>
                  <time
                    dateTime={event.at}
                    className="shrink-0 text-xs tabular-nums text-muted"
                  >
                    {now === null ? "" : formatAgo(now - Date.parse(event.at))}
                  </time>
                </li>
              );
            })}
          </ol>
        )}
    </section>
  );
}
