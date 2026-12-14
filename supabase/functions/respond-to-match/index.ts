// Setup type definitions for built-in Supabase Runtime APIs
import "@supabase/functions-js/edge-runtime.d.ts";
import { createMatchResponseHandler } from "../_shared/http.ts";

/**
 * Respond To Match Edge Function
 *
 * A fruit answers a match both fruits were told about (in ../_shared/respond.ts):
 * 1. Find the pair of the two fruits
 * 2. Decide what the answer does: wait for the other side, make a pear, or close
 * 3. Store it, only if the pair is still as it was read
 * A pear takes both fruits out of the pool.
 */
Deno.serve(createMatchResponseHandler());
