import { encodeSse, type LiveMessage } from "@/lib/live-model";
import { liveHub } from "@/lib/server/live";
import { refuseCrossOrigin } from "@/lib/server/origin";

/** A stream is never prerendered and never cached. */
export const dynamic = "force-dynamic";
/** It holds a connection open: the Node.js runtime, not the edge one. */
export const runtime = "nodejs";

/** A quiet stream still says something this often (see the browser's watchdog). */
const PING_INTERVAL_MS = 20_000;
/** How long the browser waits before it opens a broken stream again. */
const RETRY_MS = 2_000;
/** A viewer this far behind is dropped; it reconnects and reads the page again. */
const MAX_QUEUED_CHUNKS = 256;

/**
 * GET /api/live → a stream of server-sent events:
 *
 *   event: status   data: {"status":"connecting" | "live" | "down"}
 *   event: change   data: a LiveEvent (lib/live-model.ts)
 *   event: ping     data: {}
 *
 * The first event is always the current status. Every open tab is served from
 * the one connection the server holds to SurrealDB. 503 when too many streams
 * are open; 403 for another origin.
 */
export function GET(request: Request): Response {
  const refused = refuseCrossOrigin(request);
  if (refused) return refused;

  // Until the stream exists, what the hub says is kept here.
  const early: string[] = [];
  let write = (chunk: string) => void early.push(chunk);

  const unsubscribe = liveHub().subscribe((message: LiveMessage) =>
    write(encodeSse(message))
  );
  if (!unsubscribe) {
    return Response.json(
      { error: "Too many live connections are open" },
      { status: 503, headers: { "Retry-After": "10" } },
    );
  }

  const encoder = new TextEncoder();
  let ping: ReturnType<typeof setInterval> | undefined;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let ended = false;

  const end = () => {
    if (ended) return;
    ended = true;
    clearInterval(ping);
    unsubscribe();
    try {
      controller?.close();
    } catch {
      // Already closed by the other side.
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      write = (chunk) => {
        if (ended) return;
        if ((streamController.desiredSize ?? 0) < -MAX_QUEUED_CHUNKS) {
          end();
          return;
        }
        try {
          streamController.enqueue(encoder.encode(chunk));
        } catch {
          end();
        }
      };
      write(`retry: ${RETRY_MS}\n\n`);
      for (const chunk of early) write(chunk);
      ping = setInterval(
        () => write(encodeSse({ type: "ping" })),
        PING_INTERVAL_MS,
      );
    },
    // The browser closed the tab, navigated away or lost the network.
    cancel: end,
  });
  request.signal.addEventListener("abort", end, { once: true });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // no-transform: a compressing proxy would hold events back.
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
