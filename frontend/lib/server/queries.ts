import "server-only";
import type { Effect } from "effect";
import { StringRecordId, type Surreal } from "surrealdb";
import {
  type RawToldEdge,
  type RawToldPair,
  toToldPair,
} from "../answers-model";
import {
  buildMetrics,
  type RawConversation,
  type RawEdge,
  type RawMessage,
  type RawMetrics,
  type RawSummaryRow,
  toConversationDetail,
  toConversationSummary,
} from "../dashboard-model";
import { GREAT_PEAR_THRESHOLD, isFruitKey } from "../format";
import {
  INBOX_PAGE_SIZE,
  pageWindow,
  type RawInboxCounts,
  type RawInboxEntry,
  type RawInboxFruit,
  type RawInboxSummary,
  type RawPairCounts,
  toFruitInbox,
  toInboxSummary,
} from "../inbox-model";
import type { ConversationDetail, DashboardData, FruitInbox } from "../types";
import { type ConfigError, type DatabaseError, withReadOnlyDb } from "./surreal";

/**
 * Every number on the dashboard comes from this one request to SurrealDB.
 * Aggregation happens in the database; lib/dashboard-model.ts only reshapes.
 *
 * The statements are positional: the tuple type below must stay in step.
 */
const DASHBOARD_QUERY = /* surql */ `
  -- 0 every fruit, and how many of them are part of a pear (out of the pool)
  SELECT type, source, count() AS total, count(pairedWith != NONE) AS paired
    FROM fruit GROUP BY type, source;

  -- 1 conversations
  SELECT count() AS conversations,
         count(topScore >= $great) AS great,
         count(matchCount = 0) AS unmatched,
         math::mean(topScore) AS meanBest,
         math::median(topScore) AS medianBest,
         math::mean(durationMs) AS meanDurationMs
    FROM conversation GROUP ALL;

  -- 2 lift: best match vs. pool average, over the SAME conversations
  SELECT count() AS n,
         math::mean(topScore) AS meanBest,
         math::mean(poolMeanScore) AS meanPool
    FROM conversation
    WHERE poolMeanScore != NONE AND topScore != NONE
    GROUP ALL;

  -- 3 llm usage
  SELECT llm.used AS used,
         count() AS n,
         math::mean(llm.latencyMs) AS meanLatencyMs,
         math::sum(llm.inputTokens) AS inputTokens,
         math::sum(llm.outputTokens) AS outputTokens
    FROM conversation GROUP BY used;

  -- 4 proposals
  SELECT count() AS proposals,
         math::mean(math::abs(appleToOrangeScore - orangeToAppleScore)) AS meanGap
    FROM matched_with GROUP ALL;

  -- 5 histogram of the best match per arrival, in steps of 10 points
  SELECT bucket, count() AS n FROM (
    SELECT (IF topScore >= 1 THEN 9 ELSE math::floor(topScore * 10) END) AS bucket
      FROM conversation WHERE topScore != NONE
  ) GROUP BY bucket;

  -- 6 trend, newest first
  SELECT id, createdAt, fruit.type AS type, topScore, poolMeanScore
    FROM conversation ORDER BY createdAt DESC LIMIT 60;

  -- 7 outcome of every wish that was checked in a proposal
  SELECT attribute, outcome, count() AS n
    FROM array::flatten((
      SELECT VALUE array::concat(breakdown.apple, breakdown.orange) FROM matched_with
    ))
    GROUP BY attribute, outcome;

  -- 8 top pears: highest score, then backed by the most checked wishes
  SELECT in AS apple, out AS orange, mutualScore, appleToOrangeScore, orangeToAppleScore,
         array::len(breakdown.apple) + array::len(breakdown.orange) AS wishes,
         createdAt
    FROM matched_with
    ORDER BY mutualScore DESC, wishes DESC, createdAt DESC
    LIMIT 8;

  -- 9 fruits that appear in at least one proposal
  RETURN array::len(array::distinct(array::concat(
    (SELECT VALUE in FROM matched_with),
    (SELECT VALUE out FROM matched_with)
  )));

  -- 10 conversation list
  SELECT id, createdAt, fruit AS fruitId, fruit.type AS type, matchCount, topScore,
         poolMeanScore, llm.used AS llmUsed, durationMs
    FROM conversation ORDER BY createdAt DESC LIMIT 30;

  -- 11 the other party: best partners that were told about their match
  SELECT count() AS told,
         count(partnerLlm.used = true) AS byModel,
         math::sum(partnerLlm.inputTokens) AS inputTokens,
         math::sum(partnerLlm.outputTokens) AS outputTokens
    FROM conversation WHERE partner != NONE GROUP ALL;

  -- 12 inboxes: the fruits the matchmaker wrote to most
  SELECT recipient AS fruitId, recipient.type AS type, count() AS messages,
         time::max(createdAt) AS latestAt
    FROM message WHERE recipient != NONE
    GROUP BY fruitId, type
    ORDER BY messages DESC, latestAt DESC
    LIMIT 8;

  -- 13 answers, over the matches both fruits were told about
  SELECT count() AS told,
         count(status = 'paired') AS pears,
         count(status = 'declined') AS declined,
         count(status = 'withdrawn') AS withdrawn,
         count(status = NONE) AS open,
         count(appleDecision = 'accepted') + count(orangeDecision = 'accepted') AS yes,
         count(appleDecision = 'declined') + count(orangeDecision = 'declined') AS no
    FROM matched_with WHERE toldAt != NONE GROUP ALL;

  -- 14 the latest of those matches, with what each fruit answered
  SELECT in AS appleId, out AS orangeId, mutualScore, toldAt,
         appleDecision, orangeDecision, status, closedAt
    FROM matched_with WHERE toldAt != NONE
    ORDER BY toldAt DESC LIMIT 10;
`;

type DashboardRows = [
  RawMetrics["pool"],
  NonNullable<RawMetrics["conversations"]>[],
  NonNullable<RawMetrics["lift"]>[],
  RawMetrics["llm"],
  NonNullable<RawMetrics["proposals"]>[],
  RawMetrics["histogram"],
  RawMetrics["trend"],
  RawMetrics["outcomes"],
  RawMetrics["topPears"],
  number,
  RawSummaryRow[],
  NonNullable<RawMetrics["partners"]>[],
  RawInboxSummary[],
  NonNullable<RawMetrics["answers"]>[],
  RawToldPair[],
];

async function queryDashboard(db: Surreal): Promise<DashboardData> {
  const [
    pool,
    conversations,
    lift,
    llm,
    proposals,
    histogram,
    trend,
    outcomes,
    topPears,
    matchedFruits,
    list,
    partners,
    inboxes,
    answers,
    toldPairs,
  ] = await db
    .query<DashboardRows>(DASHBOARD_QUERY, { great: GREAT_PEAR_THRESHOLD })
    .json() as unknown as DashboardRows;

  return {
    metrics: buildMetrics({
      pool,
      conversations: conversations[0],
      lift: lift[0],
      llm,
      proposals: proposals[0],
      histogram,
      trend,
      outcomes,
      topPears,
      matchedFruits,
      partners: partners[0],
      answers: answers[0],
    }),
    conversations: list.map(toConversationSummary),
    inboxes: inboxes.map(toInboxSummary),
    toldPairs: toldPairs.flatMap((row) => {
      const pair = toToldPair(row);
      return pair ? [pair] : [];
    }),
  };
}

const CONVERSATION_QUERY = /* surql */ `
  LET $c = (SELECT *, fruit.* AS fruit FROM ONLY $id);
  RETURN $c;
  SELECT seq, role, kind, content, createdAt, recipient FROM message
    WHERE conversation = $id ORDER BY seq;
  -- The proposals of THIS run: edges the fruit itself initiated.
  SELECT rank, mutualScore, appleToOrangeScore, orangeToAppleScore, breakdown,
         toldAt, appleDecision, orangeDecision, status, closedAt,
         in.{ id, type, source, attributes, preferences, communication } AS apple,
         out.{ id, type, source, attributes, preferences, communication } AS orange
    FROM matched_with
    WHERE (in = $c.fruit.id OR out = $c.fruit.id) AND initiatedBy = $c.fruit.type
    ORDER BY rank;
`;

type ConversationRows = [
  null,
  RawConversation | null,
  RawMessage[],
  RawEdge[],
];

/** Ids come from the URL, so they are checked before they reach a query. */
const CONVERSATION_ID = /^conversation:conv_[0-9a-f]{32}$/;

export function isConversationId(value: unknown): value is string {
  return typeof value === "string" && CONVERSATION_ID.test(value);
}

async function queryConversation(
  db: Surreal,
  id: string,
): Promise<ConversationDetail | null> {
  if (!isConversationId(id)) return null;
  const [, conversation, messages, edges] = await db
    .query<ConversationRows>(CONVERSATION_QUERY, { id: new StringRecordId(id) })
    .json() as unknown as ConversationRows;
  return conversation
    ? toConversationDetail(conversation, messages, edges)
    : null;
}

export interface DashboardPageData extends DashboardData {
  /** The conversation named in the URL; null when absent or not found. */
  activeConversation: ConversationDetail | null;
}

/** One connection for everything a dashboard render needs. */
export const loadDashboardPage = (
  conversationId: string | undefined,
): Effect.Effect<DashboardPageData, ConfigError | DatabaseError> =>
  withReadOnlyDb(async (db) => {
    const dashboard = await queryDashboard(db);
    const activeConversation = conversationId
      ? await queryConversation(db, conversationId)
      : null;
    return { ...dashboard, activeConversation };
  });

// =============================================================================
// A FRUIT AND ITS INBOX
// =============================================================================

/** Who the fruit is, how much it was told, and how often it was proposed. */
const FRUIT_HEAD_QUERY = /* surql */ `
  LET $f = (SELECT id, type, source, attributes, preferences, communication, createdAt,
                   pairedWith, pairedAt
              FROM ONLY $id);
  RETURN $f;

  -- Everything addressed to this fruit: one lookup on message_recipient_idx.
  SELECT count() AS total, count(conversation.fruit = $id) AS asArrival
    FROM message WHERE recipient = $id GROUP ALL;

  -- An edge is always written by the fruit that arrived, so "initiated by the
  -- other kind" means: a later arrival was compared with this fruit.
  SELECT count() AS pairs,
         count(initiatedBy != $f.type) AS asCandidate,
         count(rank = 1 AND initiatedBy != $f.type) AS asBestOfNewcomer,
         math::max(mutualScore) AS bestScore,
         -- Open matches both were told about that this fruit has not answered.
         count(toldAt != NONE AND status = NONE AND (
           (in = $id AND appleDecision = NONE) OR (out = $id AND orangeDecision = NONE)
         )) AS toAnswer
    FROM matched_with WHERE in = $id OR out = $id GROUP ALL;
`;

type FruitHeadRows = [
  null,
  RawInboxFruit | null | undefined,
  RawInboxCounts[],
  RawPairCounts[],
];

/** One page of the inbox, newest first, each message with its conversation's facts. */
const FRUIT_ENTRIES_QUERY = /* surql */ `
  SELECT id, content, createdAt,
         conversation AS conversationId,
         conversation.fruit AS arrivalId,
         conversation.fruit.type AS arrivalType,
         conversation.partner AS partnerId,
         conversation.topScore AS topScore,
         conversation.matchCount AS matchCount,
         conversation.llm AS llm,
         conversation.partnerLlm AS partnerLlm
    FROM message WHERE recipient = $id
    ORDER BY createdAt DESC
    LIMIT $limit START $start;
`;

/**
 * What the fruit and the other fruits named on this page have answered: the
 * told edges between them, with whom each end is a pear with today.
 */
const FRUIT_ANSWERS_QUERY = /* surql */ `
  SELECT in, out, toldAt, appleDecision, orangeDecision, status, closedAt,
         in.pairedWith AS applePairedWith, out.pairedWith AS orangePairedWith
    FROM matched_with
    WHERE toldAt != NONE
      AND ((in = $id AND out INSIDE $others) OR (out = $id AND in INSIDE $others));
`;

/**
 * A fruit's page. Null when the key is not a fruit key or no such fruit
 * exists. `requestedPage` is fitted to the pages the inbox really has.
 */
export const loadFruitInbox = (
  key: string,
  requestedPage: number,
): Effect.Effect<FruitInbox | null, ConfigError | DatabaseError> =>
  withReadOnlyDb(async (db) => {
    if (!isFruitKey(key)) return null;
    const id = new StringRecordId(`fruit:${key}`);

    const [, fruit, counts, pairs] = await db
      .query<FruitHeadRows>(FRUIT_HEAD_QUERY, { id })
      .json() as unknown as FruitHeadRows;
    if (!fruit) return null;

    const total = counts[0]?.total ?? 0;
    const window = pageWindow(total, requestedPage, INBOX_PAGE_SIZE);
    const entries = total === 0 ? [] : (await db
      .query<[RawInboxEntry[]]>(FRUIT_ENTRIES_QUERY, {
        id,
        limit: INBOX_PAGE_SIZE,
        start: window.start,
      })
      .json() as unknown as [RawInboxEntry[]])[0];

    // One more lookup for the matches these messages are about.
    const fruitId = `fruit:${key}`;
    const others = [
      ...new Set(entries.flatMap((entry) =>
        entry.arrivalId === fruitId
          ? (entry.partnerId ? [entry.partnerId] : [])
          : [entry.arrivalId]
      )),
    ];
    const edges = others.length === 0 ? [] : (await db
      .query<[RawToldEdge[]]>(FRUIT_ANSWERS_QUERY, {
        id,
        others: others.map((other) => new StringRecordId(other)),
      })
      .json() as unknown as [RawToldEdge[]])[0];

    return toFruitInbox({
      fruit,
      counts: counts[0],
      pairs: pairs[0],
      window,
      entries,
      edges,
    });
  });
