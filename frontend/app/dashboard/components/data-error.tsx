/**
 * Shown instead of the data when the dashboard cannot read it: says what is
 * wrong and how to fix it. Used by every page that reads SurrealDB.
 */
export function DataError({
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
