import {
  ATTRIBUTE_LABELS,
  formatPercent,
  fruitEmoji,
  GREAT_PEAR_THRESHOLD,
  OUTCOME_LABELS,
  percent,
  shortFruitId,
} from "@/lib/format";
import { formatUtc } from "@/lib/time";
import type {
  CriterionOutcome,
  HistogramBucket,
  TopPear,
  TrendPoint,
  WishOutcomeRow,
} from "@/lib/types";
import { cn } from "@/lib/utils";

// =============================================================================
// These charts are plain HTML and SVG rendered on the server. Hover and focus
// tooltips are CSS (see ".viz-hit" in globals.css), and every chart has a
// table twin, so no value is reachable only by pointing at a mark.
// =============================================================================

// -----------------------------------------------------------------------------
// shared pieces
// -----------------------------------------------------------------------------

function ChartCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="card">
      <figcaption>
        <h3 className="font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-muted">{description}</p>
      </figcaption>
      <div className="mt-5">{children}</div>
    </figure>
  );
}

function EmptyChart({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex h-40 items-center justify-center text-center text-sm text-muted">
      {children}
    </p>
  );
}

function TableView({ children }: { children: React.ReactNode }) {
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-xs text-muted">View as table</summary>
      <div className="mt-2 max-h-64 overflow-auto">{children}</div>
    </details>
  );
}

const th = "px-2 py-1.5 text-left text-xs font-medium text-muted";
const td = "px-2 py-1.5 text-sm tabular-nums";

// -----------------------------------------------------------------------------
// best match per arrival, against the pool average
// -----------------------------------------------------------------------------

function linePath(values: (number | null)[], x: (index: number) => number) {
  let path = "";
  let penDown = false;
  values.forEach((value, index) => {
    if (value === null) {
      penDown = false;
      return;
    }
    path += `${penDown ? "L" : "M"}${x(index).toFixed(2)},${
      (100 - value * 100).toFixed(2)
    } `;
    penDown = true;
  });
  return path.trim();
}

/** Points a line cannot show on its own: no neighbour on either side. */
function isolatedIndexes(values: (number | null)[]): number[] {
  return values.flatMap((value, index) =>
    value !== null && (values[index - 1] ?? null) === null &&
      (values[index + 1] ?? null) === null
      ? [index]
      : []
  );
}

function lastIndex(values: (number | null)[]): number {
  for (let index = values.length - 1; index >= 0; index--) {
    if (values[index] !== null) return index;
  }
  return -1;
}

export function TrendChart({ points }: { points: TrendPoint[] }) {
  const count = points.length;
  const best = points.map((point) => point.best);
  const pool = points.map((point) => point.pool);
  const x = (index: number) => count === 1 ? 50 : (index / (count - 1)) * 100;
  const y = (value: number) => (1 - value) * 100;
  const bandWidth = count === 1 ? 100 : 100 / (count - 1);

  const lastBest = lastIndex(best);
  const lastPool = lastIndex(pool);
  const bestEnd = lastBest >= 0 ? best[lastBest] : null;
  const poolEnd = lastPool >= 0 ? pool[lastPool] : null;
  // Two end labels closer than this would overlap; the pool one then yields.
  const labelsCollide = bestEnd !== null && poolEnd !== null &&
    Math.abs(bestEnd - poolEnd) < 0.09;

  // A dot for every point a line cannot show (no neighbour) and for each end.
  // A point can be both, so the indexes go through a Set.
  const dotIndexes = (values: (number | null)[], last: number) =>
    [...new Set([...isolatedIndexes(values), last])].filter((index) => index >= 0);
  const dots = [
    ...dotIndexes(pool, lastPool).map((index) => ({ index, series: "pool" as const })),
    ...dotIndexes(best, lastBest).map((index) => ({ index, series: "best" as const })),
  ];

  return (
    <ChartCard
      title="Best match per arrival, against an average partner"
      description="Each arrival's top proposal compared with the mean score of every candidate it was compared with. The gap is what the ranking adds over a random pairing."
    >
      {count === 0
        ? <EmptyChart>No conversations yet.</EmptyChart>
        : (
          <>
            <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
              <li className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-0.5 w-5 rounded bg-[var(--viz-series)]"
                />
                Best match
              </li>
              <li className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-0.5 w-5 rounded bg-[var(--viz-context)]"
                />
                Average over all candidates
              </li>
            </ul>

            <div className="flex">
              <div className="relative h-56 w-10 shrink-0 text-xs text-muted tabular-nums">
                {[100, 50, 0].map((tick) => (
                  <span
                    key={tick}
                    className="absolute right-2 -translate-y-1/2"
                    style={{ top: `${100 - tick}%` }}
                  >
                    {tick}%
                  </span>
                ))}
              </div>

              <div className="relative h-56 min-w-0 flex-1">
                <div className="absolute inset-y-0 left-0 right-12">
                  {[0, 50, 100].map((tick) => (
                    <div
                      key={tick}
                      className="absolute inset-x-0 border-t border-[var(--viz-grid)]"
                      style={{ top: `${tick}%` }}
                    />
                  ))}

                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 h-full w-full overflow-visible"
                    aria-hidden="true"
                  >
                    <path
                      d={linePath(pool, x)}
                      fill="none"
                      stroke="var(--viz-context)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d={linePath(best, x)}
                      fill="none"
                      stroke="var(--viz-series)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>

                  {dots.map(({ index, series }) => {
                    const value = series === "best" ? best[index] : pool[index];
                    return value === null ? null : (
                      <span
                        key={`${series}-${index}`}
                        aria-hidden="true"
                        className="viz-dot"
                        style={{
                          left: `${x(index)}%`,
                          top: `${y(value)}%`,
                          background: series === "best"
                            ? "var(--viz-series)"
                            : "var(--viz-context)",
                        }}
                      />
                    );
                  })}

                  {bestEnd !== null && (
                    <span
                      className="absolute ml-2 -translate-y-1/2 text-xs font-semibold tabular-nums"
                      style={{ left: `${x(lastBest)}%`, top: `${y(bestEnd)}%` }}
                    >
                      {formatPercent(bestEnd)}
                    </span>
                  )}
                  {poolEnd !== null && !labelsCollide && (
                    <span
                      className="absolute ml-2 -translate-y-1/2 text-xs text-muted tabular-nums"
                      style={{ left: `${x(lastPool)}%`, top: `${y(poolEnd)}%` }}
                    >
                      {formatPercent(poolEnd)}
                    </span>
                  )}

                  {/* One band per arrival: the pointer only has to be nearest. */}
                  <div aria-hidden="true">
                    {points.map((point, index) => {
                      const centre = x(index);
                      const left = Math.max(0, centre - bandWidth / 2);
                      const right = Math.min(100, centre + bandWidth / 2);
                      const width = right - left;
                      const inside = width === 0 ? 50 : ((centre - left) / width) * 100;
                      return (
                        <div
                          key={point.conversationId}
                          className="viz-hit absolute inset-y-0"
                          style={{ left: `${left}%`, width: `${width}%` }}
                        >
                          <span
                            className="viz-on-hover absolute inset-y-0 w-px bg-[var(--viz-context)]"
                            style={{ left: `${inside}%` }}
                          />
                          {point.pool !== null && (
                            <span
                              className="viz-on-hover viz-dot"
                              style={{
                                left: `${inside}%`,
                                top: `${y(point.pool)}%`,
                                background: "var(--viz-context)",
                              }}
                            />
                          )}
                          {point.best !== null && (
                            <span
                              className="viz-on-hover viz-dot"
                              style={{
                                left: `${inside}%`,
                                top: `${y(point.best)}%`,
                                background: "var(--viz-series)",
                              }}
                            />
                          )}
                          <div
                            className={cn(
                              "viz-tip viz-tip--inside",
                              centre < 25 && "viz-tip--start",
                              centre > 75 && "viz-tip--end",
                            )}
                          >
                            <div className="mb-1 opacity-80">
                              {fruitEmoji(point.fruitType)} {point.fruitType} ·{" "}
                              {formatUtc(point.createdAt)}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="h-0.5 w-3 rounded bg-[var(--viz-series)]" />
                              <strong>{formatPercent(point.best)}</strong> best match
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="h-0.5 w-3 rounded bg-[var(--viz-context)]" />
                              <strong>{formatPercent(point.pool)}</strong>{" "}
                              average candidate
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="ml-10 mr-12 mt-2 flex justify-between text-xs text-muted">
              <span>{count === 1 ? "" : `oldest of ${count}`}</span>
              <span>latest arrival</span>
            </div>

            <TableView>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[var(--color-border)]">
                    <th className={th}>Arrived (UTC)</th>
                    <th className={th}>Fruit</th>
                    <th className={th}>Best match</th>
                    <th className={th}>Average candidate</th>
                  </tr>
                </thead>
                <tbody>
                  {[...points].reverse().map((point) => (
                    <tr key={point.conversationId}>
                      <td className={td}>{formatUtc(point.createdAt)}</td>
                      <td className={td}>
                        {fruitEmoji(point.fruitType)} {point.fruitType}
                      </td>
                      <td className={td}>{formatPercent(point.best)}</td>
                      <td className={td}>{formatPercent(point.pool)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableView>
          </>
        )}
    </ChartCard>
  );
}

// -----------------------------------------------------------------------------
// distribution of the best match
// -----------------------------------------------------------------------------

export function BestScoreHistogram({ buckets }: { buckets: HistogramBucket[] }) {
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const max = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const tallest = buckets.findLast((bucket) => bucket.count === max);
  const threshold = percent(GREAT_PEAR_THRESHOLD);

  return (
    <ChartCard
      title="How good is the best match?"
      description={`Arrivals by the mutual score of their top proposal, in bands of 10 points. ${threshold}% and above counts as a great pear.`}
    >
      {total === 0
        ? <EmptyChart>No conversations yet.</EmptyChart>
        : (
          <>
            <div className="flex">
              <div className="relative h-44 w-10 shrink-0 text-xs text-muted tabular-nums">
                <span className="absolute right-2 top-0 -translate-y-1/2">{max}</span>
                <span className="absolute bottom-0 right-2 translate-y-1/2">0</span>
              </div>
              <div className="relative h-44 min-w-0 flex-1">
                <div className="absolute inset-x-0 top-0 border-t border-[var(--viz-grid)]" />
                <div className="absolute inset-x-0 top-1/2 border-t border-[var(--viz-grid)]" />
                <div className="absolute inset-x-0 bottom-0 border-t border-[var(--viz-neutral)]" />
                <div className="absolute inset-0 flex">
                  {buckets.map((bucket) => (
                    <div
                      key={bucket.index}
                      tabIndex={0}
                      role="img"
                      aria-label={`${bucket.fromPercent} to ${bucket.toPercent} percent: ${bucket.count} ${
                        bucket.count === 1 ? "arrival" : "arrivals"
                      }`}
                      className="viz-hit flex h-full flex-1 flex-col items-center justify-end"
                    >
                      {bucket === tallest && (
                        <span className="mb-1 text-xs font-semibold tabular-nums">
                          {bucket.count}
                        </span>
                      )}
                      {bucket.count > 0 && (
                        <div
                          className="viz-column"
                          style={{ height: `${(bucket.count / max) * 88}%` }}
                        />
                      )}
                      <div
                        className={cn(
                          "viz-tip viz-tip--inside",
                          bucket.index < 3 && "viz-tip--start",
                          bucket.index > 6 && "viz-tip--end",
                        )}
                      >
                        <strong>{bucket.count}</strong>{" "}
                        {bucket.count === 1 ? "arrival" : "arrivals"} ·{" "}
                        {formatPercent(bucket.count / total)} of all
                        <div className="opacity-80">
                          best match {bucket.fromPercent}–{bucket.toPercent}%
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="ml-10 mt-2 flex text-center text-[11px] text-muted tabular-nums">
              {buckets.map((bucket) => (
                <span key={bucket.index} className="flex-1">
                  {bucket.fromPercent}–{bucket.toPercent}
                </span>
              ))}
            </div>
            <p className="ml-10 mt-1 text-center text-xs text-muted">
              Mutual score of the best match (%)
            </p>

            <TableView>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[var(--color-border)]">
                    <th className={th}>Best match</th>
                    <th className={th}>Arrivals</th>
                    <th className={th}>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((bucket) => (
                    <tr key={bucket.index}>
                      <td className={td}>
                        {bucket.fromPercent}–{bucket.toPercent}%
                      </td>
                      <td className={td}>{bucket.count}</td>
                      <td className={td}>{formatPercent(bucket.count / total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableView>
          </>
        )}
    </ChartCard>
  );
}

// -----------------------------------------------------------------------------
// which wishes get met
// -----------------------------------------------------------------------------

const OUTCOME_ORDER: CriterionOutcome[] = ["met", "partial", "unknown", "unmet"];

const OUTCOME_COLOURS: Record<CriterionOutcome, string> = {
  met: "var(--viz-series)",
  partial: "var(--viz-series-soft)",
  unknown: "var(--viz-neutral)",
  unmet: "var(--viz-negative)",
};

export function WishOutcomes({ rows }: { rows: WishOutcomeRow[] }) {
  return (
    <ChartCard
      title="Which wishes get met"
      description="Every wish that was checked in a proposed pair, by what the fruit asked about. Shows where the pool runs short."
    >
      {rows.length === 0
        ? <EmptyChart>No proposals yet.</EmptyChart>
        : (
          <>
            <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {OUTCOME_ORDER.map((outcome) => (
                <li key={outcome} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ background: OUTCOME_COLOURS[outcome] }}
                  />
                  {OUTCOME_LABELS[outcome]}
                </li>
              ))}
            </ul>
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--color-border)]">
                  <th className={th}>Wish about</th>
                  <th className={cn(th, "w-1/2")}>Outcome</th>
                  <th className={cn(th, "text-right")}>Met</th>
                  <th className={cn(th, "text-right")}>Not met</th>
                  <th className={cn(th, "text-right")}>Checked</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.attribute}>
                    <td className="px-2 py-2 text-sm">
                      {ATTRIBUTE_LABELS[row.attribute]}
                    </td>
                    <td className="px-2 py-2">
                      <div
                        className="flex h-2 gap-0.5 overflow-hidden rounded-full"
                        role="img"
                        aria-label={OUTCOME_ORDER.map((outcome) =>
                          `${OUTCOME_LABELS[outcome]} ${row[outcome]}`
                        ).join(", ")}
                      >
                        {OUTCOME_ORDER.map((outcome) =>
                          row[outcome] === 0 ? null : (
                            <span
                              key={outcome}
                              title={`${OUTCOME_LABELS[outcome]}: ${row[outcome]} of ${row.total}`}
                              style={{
                                flexGrow: row[outcome],
                                flexBasis: 0,
                                background: OUTCOME_COLOURS[outcome],
                              }}
                            />
                          )
                        )}
                      </div>
                    </td>
                    <td className={cn(td, "text-right font-medium")}>
                      {formatPercent(row.met / row.total)}
                    </td>
                    <td className={cn(td, "text-right")}>
                      {formatPercent(row.unmet / row.total)}
                    </td>
                    <td className={cn(td, "text-right text-muted")}>{row.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
    </ChartCard>
  );
}

// -----------------------------------------------------------------------------
// the best pairs so far
// -----------------------------------------------------------------------------

export function TopPears({ pears }: { pears: TopPear[] }) {
  return (
    <ChartCard
      title="Best pears so far"
      description="The highest-scoring proposals, with how well each side&apos;s wishes are met. Equal scores are ordered by how many wishes were actually checked: a 100% backed by eight wishes says more than a 100% backed by none."
    >
      {pears.length === 0
        ? <EmptyChart>No proposals yet.</EmptyChart>
        : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--color-border)]">
                  <th className={th}>Pair</th>
                  <th className={cn(th, "text-right")}>Mutual</th>
                  <th className={cn(th, "text-right")}>Apple&apos;s wishes</th>
                  <th className={cn(th, "text-right")}>Orange&apos;s wishes</th>
                  <th className={cn(th, "text-right")}>Checked</th>
                </tr>
              </thead>
              <tbody>
                {pears.map((pear) => (
                  <tr
                    key={`${pear.appleId}-${pear.orangeId}`}
                    className="border-b border-[var(--color-border)] last:border-b-0"
                  >
                    <td className="px-2 py-2 font-mono text-sm leading-5">
                      <div className="whitespace-nowrap">
                        <span aria-hidden="true">🍎</span>{" "}
                        {shortFruitId(pear.appleId)}
                      </div>
                      <div className="whitespace-nowrap">
                        <span aria-hidden="true">🍊</span>{" "}
                        {shortFruitId(pear.orangeId)}
                      </div>
                    </td>
                    <td className={cn(td, "text-right font-medium")}>
                      {formatPercent(pear.mutualScore)}
                    </td>
                    <td className={cn(td, "text-right")}>
                      {formatPercent(pear.appleToOrangeScore)}
                    </td>
                    <td className={cn(td, "text-right")}>
                      {formatPercent(pear.orangeToAppleScore)}
                    </td>
                    <td className={cn(td, "text-right text-muted")}>
                      {pear.wishesChecked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </ChartCard>
  );
}
