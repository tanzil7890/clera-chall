"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** Re-reads everything from SurrealDB; the current render stays up meanwhile. */
export function RefreshButton() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="btn-secondary disabled:opacity-60"
      disabled={isPending}
      aria-busy={isPending}
      onClick={() => startTransition(() => router.refresh())}
    >
      {isPending ? "Refreshing…" : "Refresh"}
    </button>
  );
}
