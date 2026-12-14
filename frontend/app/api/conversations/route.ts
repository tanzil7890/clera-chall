import { Effect, Either } from "effect";
import { startConversation } from "@/lib/server/functions";

/**
 * POST /api/conversations  { "type": "apple" | "orange" }
 *
 * Starts a new conversation: a fruit of that type arrives, is stored, matched
 * and told the result. Answers 201 with the id of the conversation; the page
 * then reads the conversation itself from SurrealDB.
 */
export async function POST(request: Request): Promise<Response> {
  // Each call creates data and costs an LLM request, so refuse other origins.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return Response.json({ error: "Cross-origin requests are not allowed" }, {
      status: 403,
    });
  }

  const body = await request.json().catch(() => null) as
    | { type?: unknown }
    | null;
  const type = body?.type;
  if (type !== "apple" && type !== "orange") {
    return Response.json({ error: 'Body must be {"type": "apple"} or {"type": "orange"}' }, {
      status: 400,
    });
  }

  const result = await Effect.runPromise(Effect.either(startConversation(type)));
  if (Either.isRight(result)) {
    return Response.json(result.right, { status: 201 });
  }

  const error = result.left;
  console.error(`Starting a conversation for an ${type} failed:`, error);
  switch (error._tag) {
    case "ConfigError":
      return Response.json({ error: error.message }, { status: 500 });
    case "FunctionUnreachable":
      return Response.json({ error: error.message }, { status: 502 });
    case "FunctionError":
      // 503 from the function means "SurrealDB is down": keep that signal.
      return Response.json({ error: error.message }, {
        status: error.status === 503 ? 503 : 502,
      });
  }
}
