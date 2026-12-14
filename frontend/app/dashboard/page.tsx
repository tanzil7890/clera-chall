import { Suspense } from "react";
import {
  BestScoreHistogram,
  TopPears,
  TrendChart,
  WishOutcomes,
} from "./components/charts";
import { ConversationList } from "./components/conversation-list";
import { ConversationPanel } from "./components/conversation-panel";
import { KpiRow } from "./components/kpi-row";
import { NewConversation } from "./components/new-conversation";
import { RefreshButton } from "./components/refresh-button";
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

  const { metrics, conversations, activeConversation } = load.data;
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
          <div className="card self-start">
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
              {pool.apples} apples and {pool.oranges} oranges in the pool (
              {pool.seed} from the seed file, {pool.generated} arrived) ·{" "}
              {metrics.conversations} conversations · {metrics.proposals}{" "}
              proposed pairs
            </p>
          </div>
          <RefreshButton />
        </div>
        <KpiRow metrics={metrics} />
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

function DataError({
  kind,
  message,
}: {
  kind: "config" | "database";
  message: string;
}) {
  return (
    <div role="alert" className="card border-[var(--viz-negative)]">
      <h2 className="text-lg font-semibold">
        {kind === "config"
          ? "The dashboard is not configured"
          : "The dashboard cannot read SurrealDB"}
      </h2>
      <p className="mt-2 font-mono text-sm">{message}</p>
      <div className="mt-4 text-sm text-muted">
        <p>From the repository root:</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {kind === "config"
            ? (
              <li>
                <code>cp frontend/.env.example frontend/.env.local</code>, then
                set <code>SURREAL_DASHBOARD_PASS</code>{" "}
                to the value in the root <code>.env</code>.
              </li>
            )
            : (
              <>
                <li>
                  <code>pnpm db:up</code> starts SurrealDB.
                </li>
                <li>
                  <code>pnpm db:setup</code>{" "}
                  creates the schema, the read-only dashboard user and the seed
                  data.
                </li>
                <li>
                  The password in <code>frontend/.env.local</code>{" "}
                  must match <code>SURREAL_DASHBOARD_PASS</code> in the root{" "}
                  <code>.env</code>.
                </li>
              </>
            )}
        </ol>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="animate-pulse" aria-hidden="true">
      <div className="mb-10 grid grid-cols-1 gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="card h-64" />
        <div className="card h-64" />
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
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
            <p className="mt-1 text-sm text-muted">
              Creating perfect pears, one match at a time
            </p>
          </div>
          <NewConversation />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <Suspense fallback={<DashboardSkeleton />}>
          <DashboardContent conversationParam={conversationParam} />
        </Suspense>
      </main>
    </div>
  );
}
