/**
 * Live updates: what a change in SurrealDB means to someone watching the
 * dashboard — pure functions, no I/O, unit-tested in live-model.test.ts.
 *
 * The server turns the rows SurrealDB reports into a small `LiveEvent`; the
 * browser folds those into a short feed and decides when to read the page
 * again. The page itself is still rendered from SurrealDB: an event says
 * "look again", it is never the source of a number on screen.
 */
import {
  formatPercent,
  fruitKey,
  isConversationId,
  isFruitKey,
  shortFruitId,
} from "./format.ts";
import type { FruitType } from "./types.ts";

// =============================================================================
// WHAT IS WATCHED
// =============================================================================

/** The tables a change is reported for. */
export const LIVE_TABLES = ["fruit", "conversation", "matched_with"] as const;
export type LiveTable = (typeof LIVE_TABLES)[number];

/**
 * The fields asked for with each change: enough to say what happened, nothing
 * that is long (messages, breakdowns) or that the page will read itself.
 */
export const LIVE_FIELDS: Record<LiveTable, readonly string[]> = {
  fruit: ["id", "source"],
  conversation: ["id", "fruit", "partner", "topScore", "matchCount"],
  matched_with: [
    "id",
    "in",
    "out",
    "mutualScore",
    "toldAt",
    "appleDecision",
    "orangeDecision",
    "status",
  ],
};

export type LiveAction = "CREATE" | "UPDATE" | "DELETE";

// =============================================================================
// EVENTS
// =============================================================================

interface PairEvent {
  /** When the server saw the change (ISO). */
  at: string;
  appleId: string;
  orangeId: string;
}

export type LiveEvent =
  /** Step 3 of an arrival: the fruit is stored; its result follows. */
  | { kind: "arriving"; at: string; fruitId: string; fruitType: FruitType }
  /** The conversation is stored: the arrival was matched and answered. */
  | {
    kind: "arrival";
    at: string;
    conversationId: string;
    fruitId: string;
    fruitType: FruitType;
    /** The best partner, when it was told about the match too. */
    partnerId: string | null;
    topScore: number | null;
    matchCount: number;
  }
  /** One of the two said yes; the other has not answered. */
  | (PairEvent & { kind: "answer"; by: FruitType })
  /** Both said yes. */
  | (PairEvent & { kind: "pear"; mutualScore: number | null })
  /** One of them said no. */
  | (PairEvent & { kind: "declined"; by: FruitType })
  /** One of them became a pear with someone else first. */
  | (PairEvent & { kind: "withdrawn" });

/**
 * What the feed shows. A withdrawn match is not a line of its own: a pear
 * withdraws every other open match of its two fruits, and a popular fruit
 * has many. The page is still read again for it.
 */
export type FeedEvent = Exclude<LiveEvent, { kind: "withdrawn" }>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** "fruit:seed_orange_07" → "orange"; null for anything that is not a fruit id. */
export function fruitTypeOf(id: unknown): FruitType | null {
  if (typeof id !== "string" || !id.startsWith("fruit:")) return null;
  const key = fruitKey(id);
  if (!isFruitKey(key)) return null;
  return /^(?:seed_)?apple_/.test(key) ? "apple" : "orange";
}

const isFruitIdOf = (id: unknown, type: FruitType): id is string =>
  fruitTypeOf(id) === type;

const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * What one reported change means, or null when it is nothing a watcher needs
 * to hear about. `value` is the record after the change, as sent by SurrealDB.
 *
 * An edge only matters here once both fruits were told about it (`toldAt`):
 * the five proposals written during an arrival are covered by the arrival.
 */
export function classifyChange(
  table: LiveTable,
  action: LiveAction,
  value: unknown,
  at: string,
): LiveEvent | null {
  if (!isRecord(value)) return null;

  if (table === "fruit") {
    // The seed file is loaded by `pnpm db:setup`, not by an arrival.
    if (action !== "CREATE" || value.source !== "generated") return null;
    const fruitType = fruitTypeOf(value.id);
    return fruitType
      ? { kind: "arriving", at, fruitId: value.id as string, fruitType }
      : null;
  }

  if (table === "conversation") {
    if (action !== "CREATE" || !isConversationId(value.id)) return null;
    const fruitType = fruitTypeOf(value.fruit);
    if (!fruitType) return null;
    return {
      kind: "arrival",
      at,
      conversationId: value.id,
      fruitId: value.fruit as string,
      fruitType,
      partnerId: fruitTypeOf(value.partner) ? value.partner as string : null,
      topScore: numberOrNull(value.topScore),
      matchCount: numberOrNull(value.matchCount) ?? 0,
    };
  }

  // matched_with: an edge always points apple → orange.
  if (action !== "UPDATE" || !value.toldAt) return null;
  if (!isFruitIdOf(value.in, "apple") || !isFruitIdOf(value.out, "orange")) {
    return null;
  }
  const pair = { at, appleId: value.in, orangeId: value.out };
  const apple = value.appleDecision ?? null;
  const orange = value.orangeDecision ?? null;

  switch (value.status ?? null) {
    case "paired":
      return { ...pair, kind: "pear", mutualScore: numberOrNull(value.mutualScore) };
    case "withdrawn":
      return { ...pair, kind: "withdrawn" };
    case "declined":
      if (apple === "declined") return { ...pair, kind: "declined", by: "apple" };
      if (orange === "declined") return { ...pair, kind: "declined", by: "orange" };
      return null;
    case null:
      // Open: worth telling only once somebody has answered.
      if (apple === "accepted" && orange === null) {
        return { ...pair, kind: "answer", by: "apple" };
      }
      if (orange === "accepted" && apple === null) {
        return { ...pair, kind: "answer", by: "orange" };
      }
      return null;
    default:
      return null;
  }
}

// =============================================================================
// THE WIRE (server-sent events)
// =============================================================================

/** The state of the server's own connection to SurrealDB. */
export type LiveStatus = "connecting" | "live" | "down";

export type LiveMessage =
  | { type: "status"; status: LiveStatus }
  | { type: "change"; event: LiveEvent }
  /** Sent while nothing happens, so a dead stream can be told from a quiet one. */
  | { type: "ping" };

/** One server-sent event: the event name is the message type, the data its JSON. */
export function encodeSse(message: LiveMessage): string {
  const data = message.type === "status"
    ? { status: message.status }
    : message.type === "change"
    ? message.event
    : {};
  return `event: ${message.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

const STATUSES: readonly LiveStatus[] = ["connecting", "live", "down"];
const isIso = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

function isLiveEvent(value: unknown): value is LiveEvent {
  if (!isRecord(value) || !isIso(value.at)) return false;
  const isType = (v: unknown) => v === "apple" || v === "orange";
  const pair = () =>
    isFruitIdOf(value.appleId, "apple") && isFruitIdOf(value.orangeId, "orange");
  switch (value.kind) {
    case "arriving":
      return fruitTypeOf(value.fruitId) === value.fruitType;
    case "arrival":
      return fruitTypeOf(value.fruitId) === value.fruitType &&
        isConversationId(value.conversationId) &&
        (value.partnerId === null || fruitTypeOf(value.partnerId) !== null) &&
        (value.topScore === null || typeof value.topScore === "number") &&
        typeof value.matchCount === "number";
    case "answer":
    case "declined":
      return pair() && isType(value.by);
    case "pear":
      return pair() &&
        (value.mutualScore === null || typeof value.mutualScore === "number");
    case "withdrawn":
      return pair();
    default:
      return false;
  }
}

/**
 * The reverse of `encodeSse`, for the browser. Anything that is not a message
 * this version understands is null: it is ignored, not trusted.
 */
export function parseLiveMessage(type: string, data: string): LiveMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (type === "ping") return { type: "ping" };
  if (type === "status") {
    return isRecord(value) && STATUSES.includes(value.status as LiveStatus)
      ? { type: "status", status: value.status as LiveStatus }
      : null;
  }
  if (type === "change") {
    return isLiveEvent(value) ? { type: "change", event: value } : null;
  }
  return null;
}

/** Live queries need a connection that stays open: http(s) → ws(s). */
export function toWebSocketUrl(url: string): string {
  return url.replace(/^http(s?):\/\//i, "ws$1://");
}

// =============================================================================
// THE BROWSER: CONNECTION, FEED, WHEN TO READ THE PAGE AGAIN
// =============================================================================

/** What the browser knows about its stream, and through it about the server's. */
export type ConnectionState =
  | "connecting"
  | "live"
  /** The stream to this dashboard's server broke; the browser is trying again. */
  | "reconnecting"
  /** The stream is fine, but the server cannot reach SurrealDB. */
  | "down"
  /** This browser has no EventSource. */
  | "unsupported";

export const CONNECTION_TEXT: Record<
  ConnectionState,
  { label: string; hint: string }
> = {
  connecting: {
    label: "Connecting…",
    hint: "Opening the live connection. The page already shows what is stored.",
  },
  live: {
    label: "Live",
    hint: "New arrivals and answers appear by themselves, from any tab or terminal.",
  },
  reconnecting: {
    label: "Reconnecting…",
    hint: "The live connection to this dashboard broke. It is being opened again; the page is read again once it is back.",
  },
  down: {
    label: "Live updates paused",
    hint: "The dashboard cannot watch SurrealDB right now. It keeps trying; use Refresh meanwhile.",
  },
  unsupported: {
    label: "Live updates off",
    hint: "This browser cannot hold a live connection. Use Refresh.",
  },
};

export interface FeedItem {
  key: string;
  event: FeedEvent;
}

/** How many events the feed keeps. */
export const FEED_LIMIT = 8;

/**
 * A fruit that was stored but whose result never came (the pipeline failed
 * after step 3) is dropped from the feed after this long. A conversation takes
 * a few seconds; the dashboard's own request for one gives up after 90.
 */
export const ARRIVING_TIMEOUT_MS = 120_000;

/** Two events with the same key are about the same thing; the later one wins. */
export function feedKey(event: FeedEvent): string {
  switch (event.kind) {
    case "arriving":
    case "arrival":
      return `arrival:${event.fruitId}`;
    case "answer":
      return `answer:${event.appleId}:${event.orangeId}:${event.by}`;
    default:
      return `${event.kind}:${event.appleId}:${event.orangeId}`;
  }
}

/**
 * The feed with one more event, newest first. The result of an arrival takes
 * the place of its "arriving" line; a repeated event does not show up twice.
 * A late "arriving" never hides a result that is already there, and a
 * withdrawn match adds no line (see `FeedEvent`).
 */
export function addToFeed(
  feed: readonly FeedItem[],
  event: LiveEvent,
): FeedItem[] {
  if (event.kind === "withdrawn") return [...feed];
  const key = feedKey(event);
  if (
    event.kind === "arriving" &&
    feed.some((item) => item.key === key && item.event.kind === "arrival")
  ) {
    return [...feed];
  }
  return [{ key, event }, ...feed.filter((item) => item.key !== key)]
    .slice(0, FEED_LIMIT);
}

/** Drops "arriving" lines whose result did not come in time. */
export function pruneFeed(
  feed: readonly FeedItem[],
  nowMs: number,
): FeedItem[] {
  const kept = feed.filter((item) =>
    item.event.kind !== "arriving" ||
    nowMs - Date.parse(item.event.at) <= ARRIVING_TIMEOUT_MS
  );
  return kept.length === feed.length ? feed as FeedItem[] : kept;
}

/** A piece of a feed line: plain words, or a fruit to link to. */
export type LivePart = string | { fruitId: string; fruitType: FruitType };

export interface LiveLine {
  icon: string;
  parts: LivePart[];
  /** Where to read more, when there is such a place. */
  link: { href: string; label: string } | null;
}

const fruit = (fruitId: string, fruitType: FruitType): LivePart => ({
  fruitId,
  fruitType,
});

/** One event in words. The component only decides how a fruit is drawn. */
export function describeLiveEvent(event: FeedEvent): LiveLine {
  switch (event.kind) {
    case "arriving":
      return {
        // Not the fruit's own emoji: its name carries that already.
        icon: "⏳",
        parts: [
          `A new ${event.fruitType}, `,
          fruit(event.fruitId, event.fruitType),
          ", is arriving: it is stored and being matched.",
        ],
        link: null,
      };
    case "arrival": {
      const other: FruitType = event.fruitType === "apple" ? "orange" : "apple";
      const parts: LivePart[] = [fruit(event.fruitId, event.fruitType)];
      if (event.partnerId) {
        parts.push(
          " arrived. Best match: ",
          fruit(event.partnerId, other),
          ` at ${formatPercent(event.topScore)}; both were told.`,
        );
      } else if (event.matchCount > 0) {
        parts.push(
          ` arrived. Its best match scores ${formatPercent(event.topScore)}; no ${other} was told.`,
        );
      } else {
        parts.push(` arrived. There is no ${other} in the pool to propose.`);
      }
      return {
        icon: "💬",
        parts,
        link: {
          href: `/dashboard?conversation=${encodeURIComponent(event.conversationId)}`,
          label: "Open the conversation",
        },
      };
    }
    case "answer": {
      const [who, whom]: [LivePart, LivePart] = event.by === "apple"
        ? [fruit(event.appleId, "apple"), fruit(event.orangeId, "orange")]
        : [fruit(event.orangeId, "orange"), fruit(event.appleId, "apple")];
      return {
        icon: "✓",
        parts: [who, " said yes to ", whom, ". One more yes makes a pear."],
        link: null,
      };
    }
    case "pear":
      return {
        icon: "🍐",
        parts: [
          fruit(event.appleId, "apple"),
          " and ",
          fruit(event.orangeId, "orange"),
          event.mutualScore === null
            ? " are a pear: both said yes and left the pool."
            : ` are a pear (${formatPercent(event.mutualScore)}): both said yes and left the pool.`,
          " Their other open matches are withdrawn.",
        ],
        link: null,
      };
    case "declined": {
      const [who, whom]: [LivePart, LivePart] = event.by === "apple"
        ? [fruit(event.appleId, "apple"), fruit(event.orangeId, "orange")]
        : [fruit(event.orangeId, "orange"), fruit(event.appleId, "apple")];
      return {
        icon: "✕",
        parts: [who, " said no to ", whom, ". That match is closed."],
        link: null,
      };
    }
  }
}

/** A feed line as plain text, with the names a fruit goes by on screen. */
export function liveLineText(line: LiveLine): string {
  return line.parts
    .map((part) => typeof part === "string" ? part : shortFruitId(part.fruitId))
    .join("");
}

/** "just now", "12 s ago", "4 min ago", "2 h ago". */
export function formatAgo(elapsedMs: number): string {
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}

// -----------------------------------------------------------------------------
// When to read the page again
// -----------------------------------------------------------------------------

/** After the last event of a burst, wait this long: a pear is several changes. */
export const REFRESH_QUIET_MS = 250;
/** ...but never keep an event waiting longer than this. */
export const REFRESH_MAX_WAIT_MS = 2_000;
/** And never read the page more often than this, however busy it gets. */
export const REFRESH_MIN_GAP_MS = 1_000;

/**
 * How long to wait, from `now`, before the page is read again.
 *
 * `firstPendingAt` is when the oldest event not yet on screen arrived;
 * `lastRefreshAt` when the page was last read (0 for never). Called on every
 * event; the caller replaces its timer with the answer.
 */
export function refreshDelay(
  now: number,
  firstPendingAt: number,
  lastRefreshAt: number,
): number {
  const afterQuiet = now + REFRESH_QUIET_MS;
  const deadline = firstPendingAt + REFRESH_MAX_WAIT_MS;
  const notBefore = lastRefreshAt + REFRESH_MIN_GAP_MS;
  return Math.max(0, Math.max(Math.min(afterQuiet, deadline), notBefore) - now);
}
