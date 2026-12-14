"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { parseLiveMessage, refreshDelay } from "@/lib/live-model";
import { useLiveUpdates } from "@/lib/live-store";

/** The server says something at least every 20 s; this long without a word is a dead stream. */
const SILENCE_LIMIT_MS = 45_000;
/** When the server refuses the stream outright (it is full), ask again after this. */
const REFUSED_RETRY_MS = 10_000;

/**
 * This tab's live connection. It draws nothing.
 *
 * It listens to GET /api/live. An event is put in the feed, and the page is
 * read again from SurrealDB (`router.refresh()`): what is on screen is always
 * what is stored, the event only says when to look. Bursts are read once.
 *
 * A hidden tab holds no connection (browsers allow only a handful per site).
 * Whenever the stream becomes live (after the page loaded, after the tab was
 * hidden, after it broke) the page is read once, because whatever happened
 * before that moment came with no event. From then on nothing can be missed.
 */
export function LiveConnection() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const setConnection = useLiveUpdates((state) => state.setConnection);
  const receive = useLiveUpdates((state) => state.receive);

  useEffect(() => {
    if (typeof EventSource === "undefined") {
      setConnection("unsupported");
      return;
    }

    let source: EventSource | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let silenceTimer: ReturnType<typeof setTimeout> | undefined;
    let reopenTimer: ReturnType<typeof setTimeout> | undefined;
    let firstPendingAt: number | null = null;
    let lastRefreshAt = 0;
    /**
     * Something may have happened that no event told us about: read the page
     * once the stream is live. True from the start, because the server
     * rendered this page a moment before the stream was opened.
     */
    let behind = true;

    const refreshSoon = () => {
      const now = Date.now();
      firstPendingAt ??= now;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        firstPendingAt = null;
        lastRefreshAt = Date.now();
        // The current render stays up while the new one is read.
        startTransition(() => router.refresh());
      }, refreshDelay(now, firstPendingAt, lastRefreshAt));
    };

    const close = () => {
      clearTimeout(silenceTimer);
      clearTimeout(reopenTimer);
      source?.close();
      source = null;
    };

    const heard = () => {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => {
        // Open, but silent: a sleeping laptop or a changed network.
        behind = true;
        setConnection("reconnecting");
        close();
        open();
      }, SILENCE_LIMIT_MS);
    };

    const open = () => {
      close();
      const stream = new EventSource("/api/live");
      source = stream;
      heard();

      stream.addEventListener("status", (message) => {
        heard();
        const parsed = parseLiveMessage("status", message.data);
        if (parsed?.type !== "status") return;
        if (parsed.status === "live") {
          if (behind) {
            behind = false;
            refreshSoon();
          }
        } else if (parsed.status === "down") {
          behind = true;
        }
        setConnection(parsed.status);
      });

      stream.addEventListener("change", (message) => {
        heard();
        const parsed = parseLiveMessage("change", message.data);
        if (parsed?.type !== "change") return;
        receive(parsed.event);
        refreshSoon();
      });

      stream.addEventListener("ping", heard);

      stream.onerror = () => {
        behind = true;
        setConnection("reconnecting");
        // The browser retries a broken stream by itself. One the server
        // refused (503 when full) it gives up on: ask again later.
        if (stream.readyState === EventSource.CLOSED) {
          clearTimeout(silenceTimer);
          clearTimeout(reopenTimer);
          reopenTimer = setTimeout(open, REFUSED_RETRY_MS);
        }
      };
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        close();
      } else if (!source) {
        behind = true;
        setConnection("connecting");
        open();
      }
    };

    if (document.visibilityState !== "hidden") open();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(refreshTimer);
      close();
    };
  }, [router, setConnection, receive]);

  return null;
}
