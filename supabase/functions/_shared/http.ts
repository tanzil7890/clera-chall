/**
 * HTTP entry points of the edge functions: get-incoming-apple and
 * get-incoming-orange share one handler, respond-to-match has the other.
 * Composition root: the only place where adapters are wired to the use cases.
 */
import type { FruitType } from "./generateFruit.ts";
import { loadConfig } from "./config.ts";
import { DatabaseUnavailableError, withDb } from "./db/client.ts";
import { createConversationStore } from "./db/conversationStore.ts";
import { createFruitStore } from "./db/fruitStore.ts";
import { createMatchStore } from "./db/matchStore.ts";
import { createMatchResponseStore } from "./db/responseStore.ts";
import { createLlmNarrator } from "./llm/narrator.ts";
import { processIncomingFruit } from "./pipeline.ts";
import { parseRespondRequest, respondToMatch } from "./respond.ts";

// CORS headers for local development
export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

export function createIncomingFruitHandler(type: FruitType) {
  return async (req: Request): Promise<Response> => {
    // Handle CORS preflight requests
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    try {
      const config = loadConfig();
      const result = await withDb(
        config.surreal,
        (db) =>
          processIncomingFruit(type, {
            fruits: createFruitStore(db),
            matches: createMatchStore(db),
            conversations: createConversationStore(db),
            narrator: createLlmNarrator(config.llm),
            matchLimit: config.matching.limit,
          }),
      );
      return json(result, 200);
    } catch (error) {
      console.error(`Error processing incoming ${type}:`, error);
      return json(
        {
          error: `Failed to process incoming ${type}`,
          details: error instanceof Error ? error.message : "Unknown error",
        },
        // 503 tells the caller "retry later"; everything else is our bug or config.
        error instanceof DatabaseUnavailableError ? 503 : 500,
      );
    }
  };
}

const CONFLICTS: Record<string, string> = {
  already_answered: "This fruit has already given the opposite answer.",
  closed: "This match is closed and takes no new answer.",
  unavailable: "One of the two fruits is already part of a pear.",
};

/**
 * A fruit answers a match it was told about.
 * POST { fruitId, partnerId, decision: "accept" | "decline" }
 *   200  the answer is stored (or had been given before: "changed": false)
 *   400  the body is not a valid answer
 *   404  these two fruits were not told about a match with each other
 *   409  the match can no longer take this answer; the body says why
 */
export function createMatchResponseHandler() {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }
    if (req.method !== "POST") {
      return json(
        { error: "Method not allowed", details: "Answer a match with POST." },
        405,
      );
    }

    const parsed = parseRespondRequest(await req.json().catch(() => undefined));
    if (!parsed.ok) {
      return json({ error: "Invalid request", details: parsed.details }, 400);
    }
    const { input } = parsed;

    try {
      const config = loadConfig();
      const result = await withDb(
        config.surreal,
        (db) =>
          respondToMatch(input, { matches: createMatchResponseStore(db) }),
      );
      if (result.kind === "not_found") {
        return json({
          error: "No such match",
          details:
            "These two fruits were not told about a match with each other.",
        }, 404);
      }
      if (result.kind === "conflict") {
        return json({
          error: "The match cannot take this answer",
          details: CONFLICTS[result.reason],
          reason: result.reason,
          side: result.side,
          match: result.match,
        }, 409);
      }
      return json({
        fruitId: input.fruitId,
        partnerId: input.partnerId,
        side: result.side,
        changed: result.changed,
        match: result.match,
      }, 200);
    } catch (error) {
      console.error("Error answering a match:", error);
      return json(
        {
          error: "Failed to answer the match",
          details: error instanceof Error ? error.message : "Unknown error",
        },
        error instanceof DatabaseUnavailableError ? 503 : 500,
      );
    }
  };
}
