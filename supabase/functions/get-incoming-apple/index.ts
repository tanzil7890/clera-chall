// Setup type definitions for built-in Supabase Runtime APIs
import "@supabase/functions-js/edge-runtime.d.ts";
import { createIncomingFruitHandler } from "../_shared/http.ts";

/**
 * Get Incoming Apple Edge Function
 *
 * Task Flow (implemented in ../_shared/pipeline.ts):
 * 1. Generate a new apple instance
 * 2. Capture the new apple's communication (attributes and preferences)
 * 3. Store the new apple in SurrealDB
 * 4. Match the new apple to existing oranges
 * 5. Communicate matching results back to the apple via LLM
 */
Deno.serve(createIncomingFruitHandler("apple"));
