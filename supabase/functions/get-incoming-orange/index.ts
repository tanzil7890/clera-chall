// Setup type definitions for built-in Supabase Runtime APIs
import "@supabase/functions-js/edge-runtime.d.ts";
import { createIncomingFruitHandler } from "../_shared/http.ts";

/**
 * Get Incoming Orange Edge Function
 *
 * Task Flow (implemented in ../_shared/pipeline.ts):
 * 1. Generate a new orange instance
 * 2. Capture the new orange's communication (attributes and preferences)
 * 3. Store the new orange in SurrealDB
 * 4. Match the new orange to existing apples
 * 5. Communicate matching results back to the orange via LLM
 */
Deno.serve(createIncomingFruitHandler("orange"));
