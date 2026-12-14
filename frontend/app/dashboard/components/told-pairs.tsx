import { formatPercent } from "@/lib/format";
import { formatUtc } from "@/lib/time";
import type { ToldPair } from "@/lib/types";
import { DecisionMark, StatusChip } from "./answer-marks";
import { FruitLink } from "./fruit-link";

const th = "px-2 py-1.5 text-left text-xs font-medium text-muted";
const td = "px-2 py-2 text-sm";

/**
 * The latest matches both fruits were told about, and what each of them
 * answered. A fruit answers on its own page; this table is where the result
 * can be read at a glance.
 */
export function ToldPairs({ pairs }: { pairs: ToldPair[] }) {
  return (
    <figure className="card">
      <figcaption>
        <h3 className="font-semibold">Matches and their answers</h3>
        <p className="mt-1 text-sm text-muted">
          The latest matches both fruits were told about. Each fruit accepts or
          declines on its own page; a yes from both makes a pear, and the two
          leave the pool. One no closes the match. A match is withdrawn when
          one of its fruits becomes a pear with someone else first.
        </p>
      </figcaption>
      <div className="mt-5">
        {pairs.length === 0
          ? (
            <p className="flex h-24 items-center justify-center text-center text-sm text-muted">
              Nobody has been told about a match yet.
            </p>
          )
          : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[var(--color-border)]">
                    <th className={th}>Pair</th>
                    <th className={`${th} text-right`}>Mutual</th>
                    <th className={th}>Apple&apos;s answer</th>
                    <th className={th}>Orange&apos;s answer</th>
                    <th className={th}>Outcome</th>
                    <th className={th}>Told</th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((pair) => (
                    <tr
                      key={`${pair.appleId}-${pair.orangeId}`}
                      className="border-b border-[var(--color-border)] last:border-b-0"
                    >
                      <td className="px-2 py-2 font-mono text-sm leading-5">
                        <div className="whitespace-nowrap">
                          <FruitLink id={pair.appleId} type="apple" />
                        </div>
                        <div className="whitespace-nowrap">
                          <FruitLink id={pair.orangeId} type="orange" />
                        </div>
                      </td>
                      <td className={`${td} text-right font-medium tabular-nums`}>
                        {formatPercent(pair.mutualScore)}
                      </td>
                      <td className={td}>
                        <DecisionMark decision={pair.apple} />
                      </td>
                      <td className={td}>
                        <DecisionMark decision={pair.orange} />
                      </td>
                      <td className={td}>
                        <StatusChip status={pair.status} />
                      </td>
                      <td className={`${td} whitespace-nowrap text-muted`}>
                        <time dateTime={pair.toldAt}>
                          {formatUtc(pair.toldAt)}
                        </time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </figure>
  );
}
