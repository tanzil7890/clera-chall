import Link from "next/link";
import { FruitPageShell } from "./shell";

export default function FruitNotFound() {
  return (
    <FruitPageShell>
      <div className="card flex min-h-[20rem] flex-col items-center justify-center text-center text-muted">
        <p className="text-4xl" aria-hidden="true">🍎 ❓ 🍊</p>
        <h1 className="mt-4 text-lg font-medium text-[var(--color-foreground)]">
          That fruit does not exist
        </h1>
        <p className="mt-2 max-w-md text-sm">
          A fruit&apos;s page is opened from its name on the dashboard: in a
          conversation, in the list of inboxes, or in the best pears.
        </p>
        <Link href="/dashboard" className="btn-secondary mt-6">
          Back to the dashboard
        </Link>
      </div>
    </FruitPageShell>
  );
}
