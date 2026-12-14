import { assertEquals } from "std/assert";

/**
 * Bare imports are resolved through whichever deno.json is in effect:
 * each edge function uses its OWN file, tests use _shared/deno.json, and
 * the database setup script uses surrealdb/deno.json. If their versions
 * drift apart, code that passes tests can fail at runtime — so fail here.
 */
const CONSUMERS: Record<string, string[]> = {
  "../get-incoming-apple/deno.json": [
    "@supabase/functions-js",
    "surrealdb",
    "ai",
    "@ai-sdk/anthropic",
  ],
  "../get-incoming-orange/deno.json": [
    "@supabase/functions-js",
    "surrealdb",
    "ai",
    "@ai-sdk/anthropic",
  ],
  "../respond-to-match/deno.json": [
    "@supabase/functions-js",
    "surrealdb",
    "ai",
    "@ai-sdk/anthropic",
  ],
  "../../../surrealdb/deno.json": ["surrealdb"],
};

async function importsOf(path: string): Promise<Record<string, string>> {
  const file = new URL(path, import.meta.url);
  return JSON.parse(await Deno.readTextFile(file)).imports;
}

Deno.test("every import map pins the same versions as _shared/deno.json", async () => {
  const shared = await importsOf("./deno.json");
  for (const [path, dependencies] of Object.entries(CONSUMERS)) {
    const own = await importsOf(path);
    for (const dependency of dependencies) {
      assertEquals(
        own[dependency],
        shared[dependency],
        `${path}: ${dependency}`,
      );
    }
  }
});
