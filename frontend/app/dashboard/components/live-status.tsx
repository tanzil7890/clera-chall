"use client";

import { CONNECTION_TEXT } from "@/lib/live-model";
import { useLiveUpdates } from "@/lib/live-store";

/**
 * Whether this page updates by itself right now. Always a word next to the
 * dot, never colour alone; the explanation is in the tooltip.
 */
export function LiveStatus() {
  const connection = useLiveUpdates((state) => state.connection);
  const { label, hint } = CONNECTION_TEXT[connection];
  return (
    <span className="chip" role="status" title={hint} data-live={connection}>
      <span
        className={`live-dot live-dot--${connection}`}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
