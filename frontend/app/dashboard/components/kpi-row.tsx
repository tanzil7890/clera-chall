import {
  countOf,
  formatCompact,
  formatDuration,
  formatPercent,
  GREAT_PEAR_THRESHOLD,
  percent,
} from "@/lib/format";
import type { DashboardMetrics } from "@/lib/types";

interface StatTileProps {
  label: string;
  value: string;
  /** Says exactly what the number is, so it cannot be misread. */
  note: string;
}

export function StatTile({ label, value, note }: StatTileProps) {
  return (
    <div className="metric-card">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-2 text-3xl font-semibold tracking-tight">{value}</dd>
      <dd className="mt-2 text-sm text-muted">{note}</dd>
    </div>
  );
}

/**
 * The headline numbers. Each tile answers one question about whether the
 * matchmaking works, and its note defines the number.
 */
export function KpiRow({ metrics }: { metrics: DashboardMetrics }) {
  const { lift, llm, coverage, partners, answers, pool } = metrics;
  const given = answers.yes + answers.no;
  const left = pool.total - pool.available.total;
  const threshold = percent(GREAT_PEAR_THRESHOLD);
  const liftPoints = lift ? percent(lift.meanBest) - percent(lift.meanPool) : null;

  return (
    <dl className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      <StatTile
        label="Great pears"
        value={formatPercent(metrics.greatPearRate)}
        note={metrics.conversations === 0
          ? `Share of arrivals whose best match scores ${threshold}% or higher.`
          : `${metrics.greatPears} of ${metrics.conversations} arrivals got a best match of ${threshold}% or higher.`}
      />
      <StatTile
        label="Best match vs. pool average"
        value={liftPoints === null ? "—" : `+${liftPoints} pts`}
        note={lift
          ? `Best match ${formatPercent(lift.meanBest)} against ${
            formatPercent(lift.meanPool)
          } for an average partner, over ${lift.conversations} ${
            lift.conversations === 1 ? "arrival" : "arrivals"
          } with a recorded baseline.`
          : "How much better the proposed partner is than an average one. Recorded for new conversations."}
      />
      <StatTile
        label="Average best match"
        value={formatPercent(metrics.meanBestScore)}
        note={`Mean mutual score of the top proposal per arrival; median ${
          formatPercent(metrics.medianBestScore)
        }.`}
      />
      <StatTile
        label="Gap between the two sides"
        value={metrics.meanDirectionGap === null
          ? "—"
          : `${percent(metrics.meanDirectionGap)} pts`}
        note="Average difference between how well each side's wishes are met, over all proposals. 0 means both are equally happy."
      />
      <StatTile
        label="Fruits with a proposal"
        value={coverage.total === 0
          ? "—"
          : `${coverage.matched} of ${coverage.total}`}
        note={`Fruits that appear in at least one proposed pair${
          coverage.total === 0
            ? "."
            : ` (${formatPercent(coverage.matched / coverage.total)}).`
        }`}
      />
      <StatTile
        label="Told by the LLM"
        value={metrics.conversations === 0
          ? "—"
          : `${llm.narrated} of ${metrics.conversations}`}
        note={llm.narrated === 0
          ? "Results written by the model. The rest used the built-in template."
          : `Model answered in ${formatDuration(llm.meanLatencyMs)} on average; ${
            formatCompact(llm.inputTokens)
          } tokens in, ${
            formatCompact(llm.outputTokens)
          } out. ${llm.template} used the template. ${partners.told} best ${
            partners.told === 1 ? "partner was" : "partners were"
          } told as well (${partners.byModel} by the model).`}
      />
      <StatTile
        label="Pears made"
        value={answers.told === 0 ? "—" : `${answers.pears} of ${answers.told}`}
        note={answers.told === 0
          ? "Matches both fruits were told about and both said yes to."
          : `Matches where both fruits said yes, out of the ${answers.told} they were told about. ${answers.open} still open, ${answers.declined} declined, ${answers.withdrawn} withdrawn because a fruit became a pear with someone else.`}
      />
      <StatTile
        label="Answers that were a yes"
        value={given === 0 ? "—" : formatPercent(answers.yes / given)}
        note={given === 0
          ? "No fruit has answered a match yet. Each fruit accepts or declines on its own page."
          : `${answers.yes} yes and ${answers.no} no so far. A match takes a yes from both fruits; one no closes it.`}
      />
      <StatTile
        label="Still in the pool"
        value={pool.total === 0 ? "—" : `${pool.available.total} of ${pool.total}`}
        note={pool.total === 0
          ? "Fruits that can still be proposed to a new arrival."
          : `${countOf(pool.available.apples, "apple")} and ${
            countOf(pool.available.oranges, "orange")
          } can still be proposed. ${
            left === 0
              ? "No fruit has left as a pear yet."
              : `${countOf(left, "fruit")} left as ${
                countOf(answers.pears, "pear")
              }.`
          }`}
      />
    </dl>
  );
}
