import { Effect, Either } from "effect";
import { parseAnswerBody } from "@/lib/answers-model";
import { answerMatch } from "@/lib/server/functions";
import { refuseCrossOrigin } from "@/lib/server/origin";

/**
 * POST /api/matches/respond
 *   { "fruitId": "fruit:…", "partnerId": "fruit:…", "decision": "accept" | "decline" }
 *
 * A fruit answers a match both fruits were told about. The dashboard itself
 * only reads SurrealDB; the answer is written by the respond-to-match edge
 * function, which this route calls from the server.
 *
 *   200  stored (or given before): { status, changed }
 *   400  the body is not an answer
 *   404  these two fruits were not told about a match with each other
 *   409  the match can no longer take this answer: { error, reason }
 */
export async function POST(request: Request): Promise<Response> {
  // An answer is final, so it must come from this dashboard and nowhere else.
  const refusal = refuseCrossOrigin(request);
  if (refusal) return refusal;

  const parsed = parseAnswerBody(await request.json().catch(() => null));
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const result = await Effect.runPromise(
    Effect.either(answerMatch(parsed.request)),
  );
  if (Either.isRight(result)) {
    return Response.json(result.right, { status: 200 });
  }

  const error = result.left;
  switch (error._tag) {
    case "MatchConflict":
      // Expected in normal use (the other fruit was faster): not logged as an error.
      return Response.json({ error: error.message, reason: error.reason }, {
        status: 409,
      });
    case "ConfigError":
      console.error("Answering a match failed:", error);
      return Response.json({ error: error.message }, { status: 500 });
    case "FunctionUnreachable":
      console.error("Answering a match failed:", error);
      return Response.json({ error: error.message }, { status: 502 });
    case "FunctionError": {
      console.error("Answering a match failed:", error);
      // 400 and 404 are about this request, 503 means "SurrealDB is down":
      // those signals are kept. Anything else is a fault behind this server.
      const status = [400, 404, 503].includes(error.status)
        ? error.status
        : 502;
      return Response.json({ error: error.message }, { status });
    }
  }
}
