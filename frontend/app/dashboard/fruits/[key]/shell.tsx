import Link from "next/link";
import { LiveStatus } from "../../components/live-status";

/** The frame of a fruit's page: a slim bar back to the dashboard, then the content. */
export function FruitPageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-900/80">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <Link href="/dashboard" className="text-sm font-medium hover:underline">
            <span aria-hidden="true">←</span> 🍎 Matchmaking Dashboard 🍊
          </Link>
          <LiveStatus />
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
    </div>
  );
}
