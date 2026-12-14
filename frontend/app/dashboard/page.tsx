import { Suspense } from "react";
import {
  BestScoreHistogram,
  TopPears,
  TrendChart,
  WishOutcomes,
} from "./components/charts";
import { ConversationList } from "./components/conversation-list";
import { ConversationPanel } from "./components/conversation-panel";
import { DataError } from "./components/data-error";
import { InboxList } from "./components/inbox-list";
import { KpiRow } from "./components/kpi-row";
import { LiveActivity } from "./components/live-activity";
import { LiveStatus } from "./components/live-status";
import { NewConversation } from "./components/new-conversation";
import { RefreshButton } from "./components/refresh-button";
import { ToldPairs } from "./components/told-pairs";
import { getDashboardData } from "./loader";

/**
 * The dashboard reads SurrealDB on every request: it must never be
 * prerendered at build time or served from a cache.
 */
export const dynamic = "force-dynamic";

// =============================================================================
// SERVER DATA LOADING
// =============================================================================

async function DashboardContent({
  conversationParam,
}: {
  conversationParam: string | undefined;
}) {
  const load = await getDashboardData(conversationParam);

  if (!load.ok) {
    return <DataError kind={load.kind} message={load.message} />;
  }

  const { metrics, conversations, inboxes, toldPairs, activeConversation } =
    load.data;
  const { pool } = metrics;

  return (
    <>
      {/* 1. The conversation: the visualization of fruit ↔ system. */}
      <section className="mb-10" aria-labelledby="conversations-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="conversations-heading" className="text-lg font-semibold">
              Conversations
            </h2>
            <p className="mt-1 text-sm text-muted">
              What a fruit said, what the system did with it, and what the
              matchmaker answered.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-6 self-start">
            <div className="card">
              <h3 className="mb-3 text-sm font-medium text-muted">
                Recent ({conversations.length}
                {metrics.conversations > conversations.length
                  ? ` of ${metrics.conversations}`
                  : ""})
              </h3>
              <ConversationList
                conversations={conversations}
                activeId={activeConversation?.id ?? null}
              />
            </div>
            <div className="card">
              <h3 className="text-sm font-medium text-muted">Inboxes</h3>
              <p className="mt-1 text-xs text-muted">
                The fruits the matchmaker wrote to most. Open one to read
                everything it was told.
              </p>
              <InboxList inboxes={inboxes} />
            </div>
          </div>
          <div className="card self-start">
            <ConversationPanel
              conversation={activeConversation}
              missing={load.requestedConversationMissing}
            />
          </div>
        </div>
      </section>

      {/* 2. Is the matching any good? */}
      <section className="mb-10" aria-labelledby="quality-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="quality-heading" className="text-lg font-semibold">
              Is the matching any good?
            </h2>
            <p className="mt-1 text-sm text-muted">
              {pool.apples} apples and {pool.oranges} oranges (
              {pool.seed} from the seed file, {pool.generated} arrived),{" "}
              {pool.available.total} of them in the pool ·{" "}
              {metrics.conversations} conversations · {metrics.proposals}{" "}
              proposed pairs
            </p>
          </div>
          <RefreshButton />
        </div>
        <KpiRow metrics={metrics} />
      </section>

      {/* 3. What the fruits said to their matches. */}
      <section className="mb-10">
        <ToldPairs pairs={toldPairs} />
      </section>

      <section className="mb-10 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <TrendChart points={metrics.trend} />
        <BestScoreHistogram buckets={metrics.bestScoreHistogram} />
        <WishOutcomes rows={metrics.wishOutcomes} />
        <TopPears pears={metrics.topPears} />
      </section>
    </>
  );
}

// =============================================================================
// STATES
// =============================================================================

function DashboardSkeleton() {
  return (
    <div className="animate-pulse" aria-hidden="true">
      <div className="mb-10 grid grid-cols-1 gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="card h-64" />
        <div className="card h-64" />
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 9 }).map((_, index) => (
          <div key={index} className="metric-card h-32" />
        ))}
      </div>
    </div>
  );
}

// =============================================================================
// PAGE
// =============================================================================

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { conversation } = await searchParams;
  const conversationParam = typeof conversation === "string"
    ? conversation
    : undefined;

  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-900/80">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              🍎 Matchmaking Dashboard 🍊
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              Creating perfect pears, one match at a time
              <LiveStatus />
            </p>
          </div>
          <NewConversation />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Outside the data boundary: it also says so when SurrealDB is away. */}
        <LiveActivity />
        <Suspense fallback={<DashboardSkeleton />}>
          <DashboardContent conversationParam={conversationParam} />
        </Suspense>
      </main>
    </div>
  );
}
