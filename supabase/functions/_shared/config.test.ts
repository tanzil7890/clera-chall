import { assertEquals, assertThrows } from "std/assert";
import { ConfigError, loadConfig } from "./config.ts";

const base: Record<string, string> = {
  SURREAL_URL: "http://localhost:8000",
  SURREAL_NAMESPACE: "ns",
  SURREAL_DATABASE: "db",
  SURREAL_USER: "user",
  SURREAL_PASS: "pass",
};
const reader = (values: Record<string, string>) => (name: string) =>
  values[name];

Deno.test("applies defaults for optional settings", () => {
  const config = loadConfig(reader(base));
  assertEquals(config.llm, {
    apiKey: undefined,
    model: "claude-opus-5-5",
    timeoutMs: 30_000,
  });
  assertEquals(config.matching.limit, 5);
});

Deno.test("names the missing variable", () => {
  const { SURREAL_PASS: _omitted, ...incomplete } = base;
  assertThrows(
    () => loadConfig(reader(incomplete)),
    ConfigError,
    "SURREAL_PASS",
  );
});

Deno.test("rejects out-of-range numbers instead of guessing", () => {
  assertThrows(
    () => loadConfig(reader({ ...base, MATCH_LIMIT: "0" })),
    ConfigError,
    "MATCH_LIMIT",
  );
  assertThrows(
    () => loadConfig(reader({ ...base, LLM_TIMEOUT_MS: "soon" })),
    ConfigError,
  );
});
