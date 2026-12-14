/**
 * Turns raw SurrealDB rows into a fruit's inbox — pure functions, no I/O,
 * unit-tested in inbox-model.test.ts.
 *
 * The queries that produce these rows live in lib/server/queries.ts.
 */
import {
  findToldEdge,
  type RawToldEdge,
  toPairView,
} from "./answers-model.ts";
import {
  numberOrNull,
  type RawFruit,
  toLlm,
  toProfile,
} from "./dashboard-model.ts";
import type {
  ConversationLlm,
  FruitInbox,
  FruitType,
  InboxEntry,
  InboxSummary,
} from "./types.ts";

/** Messages per page of an inbox. The query never reads more than this. */
export const INBOX_PAGE_SIZE = 20;

// =============================================================================
// RAW ROWS (what the queries return)
// =============================================================================

export interface RawInboxSummary {
  fruitId: string;
  type: FruitType;
  messages: number;
  latestAt: string;
}

export interface RawInboxCounts {
  total: number;
  asArrival: number;
}

/** The fruit of a fruit page: a stored fruit plus when it arrived and its pear. */
export type RawInboxFruit = RawFruit & {
  createdAt: string;
  pairedWith?: string | null;
  pairedAt?: string | null;
};

export interface RawPairCounts {
  pairs: number;
  asCandidate: number;
  asBestOfNewcomer: number;
  /** Open matches this fruit has not answered; absent before answers existed. */
  toAnswer?: number | null;
  /** Absent (or not a finite number) when the fruit is in no pair. */
  bestScore?: number | null;
}

/** A message with the facts of the conversation it belongs to. */
export interface RawInboxEntry {
  id: string;
  content: string;
  createdAt: string;
  conversationId: string;
  /** The fruit that conversation is about: the one that arrived. */
  arrivalId: string;
  arrivalType: FruitType;
  /** The best partner that was told; absent when nobody else was. */
  partnerId?: string | null;
  topScore?: number | null;
  matchCount: number;
  llm?: Partial<ConversationLlm> | null;
  partnerLlm?: Partial<ConversationLlm> | null;
}

// =============================================================================
// PAGING
// =============================================================================

/** The `page` parameter of a URL: "3" → 3; absent, junk or 0 → 1. */
export function parsePage(value: string | undefined): number {
  if (value === undefined || !/^\d{1,6}$/.test(value)) return 1;
  return Math.max(1, Number(value));
}

export interface PageWindow {
  /** 1-based, and always a page that exists. */
  page: number;
  pageCount: number;
  /** Rows to skip. */
  start: number;
}

/** Fits a requested page to what is there: page 9 of 2 becomes page 2. */
export function pageWindow(
  total: number,
  requestedPage: number,
  pageSize: number,
): PageWindow {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(requestedPage) || 1), pageCount);
  return { page, pageCount, start: (page - 1) * pageSize };
}

// =============================================================================
// INBOX
// =============================================================================

const otherType = (type: FruitType): FruitType =>
  type === "apple" ? "orange" : "apple";

export function toInboxSummary(row: RawInboxSummary): InboxSummary {
  return {
    fruitId: row.fruitId,
    fruitType: row.type,
    messages: row.messages,
    latestAt: row.latestAt,
  };
}

/**
 * A message reads differently depending on who received it. The fruit that
 * arrived was told its matches, and that message was produced as `llm`; its
 * best partner was told about the newcomer, produced as `partnerLlm`.
 */
export function toInboxEntry(
  fruitId: string,
  row: RawInboxEntry,
  /** The told edges between this fruit and the counterparts on the page. */
  edges: RawToldEdge[] = [],
): InboxEntry {
  const isArrival = row.arrivalId === fruitId;
  const partnerId = row.partnerId ?? null;
  const counterpart = isArrival
    ? (partnerId === null
      ? null
      : { id: partnerId, type: otherType(row.arrivalType) })
    : { id: row.arrivalId, type: row.arrivalType };
  const edge = counterpart && findToldEdge(edges, fruitId, counterpart.id);
  return {
    id: row.id,
    createdAt: row.createdAt,
    content: row.content,
    conversationId: row.conversationId,
    reason: isArrival ? "arrival" : "partner",
    counterpart,
    topScore: numberOrNull(row.topScore),
    matchCount: row.matchCount,
    llm: toLlm(isArrival ? row.llm : row.partnerLlm),
    pair: edge ? toPairView(fruitId, edge) : null,
  };
}

export function toFruitInbox(raw: {
  fruit: RawInboxFruit;
  counts: RawInboxCounts | undefined;
  pairs: RawPairCounts | undefined;
  window: PageWindow;
  entries: RawInboxEntry[];
  edges?: RawToldEdge[];
}): FruitInbox {
  const total = raw.counts?.total ?? 0;
  const asArrival = raw.counts?.asArrival ?? 0;
  const pairedWith = raw.fruit.pairedWith ?? null;
  return {
    fruit: { ...toProfile(raw.fruit), createdAt: raw.fruit.createdAt },
    pairedWith: pairedWith === null
      ? null
      : { id: pairedWith, type: otherType(raw.fruit.type) },
    pairedAt: raw.fruit.pairedAt ?? null,
    toAnswer: raw.pairs?.toAnswer ?? 0,
    total,
    asArrival,
    asPartner: total - asArrival,
    pairs: {
      total: raw.pairs?.pairs ?? 0,
      asCandidate: raw.pairs?.asCandidate ?? 0,
      asBestOfNewcomer: raw.pairs?.asBestOfNewcomer ?? 0,
      bestScore: numberOrNull(raw.pairs?.bestScore),
    },
    page: raw.window.page,
    pageCount: raw.window.pageCount,
    pageSize: INBOX_PAGE_SIZE,
    entries: raw.entries.map((row) =>
      toInboxEntry(raw.fruit.id, row, raw.edges ?? [])
    ),
  };
}
