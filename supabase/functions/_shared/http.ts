/**
 * HTTP entry point shared by get-incoming-apple and get-incoming-orange.
 * Composition root: the only place where adapters are wired to the pipeline.
 */
import type { FruitType } from "./generateFruit.ts";
import { loadConfig } from "./config.ts";
import { DatabaseUnavailableError, withDb } from "./db/client.ts";
import { createConversationStore } from "./db/conversationStore.ts";
import { createFruitStore } from "./db/fruitStore.ts";
import { createMatchStore } from "./db/matchStore.ts";
import { createLlmNarrator } from "./llm/narrator.ts";
import { processIncomingFruit } from "./pipeline.ts";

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
