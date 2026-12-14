import { liveHub } from "@/lib/server/live";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/live/status → {"status":"idle" | "connecting" | "live" | "down","listeners":n}
 *
 * What the server's live connection to SurrealDB is doing right now, and how
 * many streams are open. "idle" means nobody is watching, so nothing is open.
 * Asking does not open anything.
 */
export function GET(): Response {
  return Response.json(liveHub().snapshot(), {
    headers: { "Cache-Control": "no-store" },
  });
}
