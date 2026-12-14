import "server-only";
import type { Effect } from "effect";
import { StringRecordId, type Surreal } from "surrealdb";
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
import { GREAT_PEAR_THRESHOLD } from "../format";
import type { ConversationDetail, DashboardData } from "../types";
import { type ConfigError, type DatabaseError, withReadOnlyDb } from "./surreal";

/**
 * Every number on the dashboard comes from this one request to SurrealDB.
 * Aggregation happens in the database; lib/dashboard-model.ts only reshapes.
 *
 * The statements are positional: the tuple type below must stay in step.
 */
const DASHBOARD_QUERY = /* surql */ `
  -- 0 pool
  SELECT type, source, count() AS total FROM fruit GROUP BY type, source;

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
    }),
    conversations: list.map(toConversationSummary),
  };
}

const CONVERSATION_QUERY = /* surql */ `
  LET $c = (SELECT *, fruit.* AS fruit FROM ONLY $id);
  RETURN $c;
  SELECT seq, role, kind, content, createdAt, recipient FROM message
    WHERE conversation = $id ORDER BY seq;
  -- The proposals of THIS run: edges the fruit itself initiated.
  SELECT rank, mutualScore, appleToOrangeScore, orangeToAppleScore, breakdown,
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
