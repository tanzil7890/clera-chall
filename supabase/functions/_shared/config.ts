/**
 * Typed configuration, read once per request from environment variables.
 *
 * Locally the values come from supabase/functions/.env (see .env.example);
 * in production from `supabase secrets set`. Nothing else in the codebase
 * calls Deno.env directly.
 */

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface SurrealConfig {
  url: string;
  namespace: string;
  database: string;
  username: string;
  password: string;
}

export interface LlmConfig {
  /** Undefined disables the model call; the narrator then uses its template. */
  apiKey: string | undefined;
  model: string;
  timeoutMs: number;
}

export interface AppConfig {
  surreal: SurrealConfig;
  llm: LlmConfig;
  matching: { limit: number };
}

type EnvReader = (name: string) => string | undefined;

function required(env: EnvReader, name: string): string {
  const value = env(name)?.trim();
  if (!value) {
    throw new ConfigError(`Missing required environment variable ${name}`);
  }
  return value;
}

function optional(env: EnvReader, name: string): string | undefined {
  const value = env(name)?.trim();
  return value ? value : undefined;
}

function integer(
  env: EnvReader,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = optional(env, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(
      `${name} must be an integer between ${min} and ${max}, got "${raw}"`,
    );
  }
  return value;
}

export function loadConfig(
  env: EnvReader = (name) => Deno.env.get(name),
): AppConfig {
  return {
    surreal: {
      url: required(env, "SURREAL_URL"),
      namespace: required(env, "SURREAL_NAMESPACE"),
      database: required(env, "SURREAL_DATABASE"),
      username: required(env, "SURREAL_USER"),
      password: required(env, "SURREAL_PASS"),
    },
    llm: {
      apiKey: optional(env, "ANTHROPIC_API_KEY"),
      model: optional(env, "LLM_MODEL") ?? "claude-opus-5-5",
      timeoutMs: integer(env, "LLM_TIMEOUT_MS", 30_000, 1_000, 120_000),
    },
    matching: {
      limit: integer(env, "MATCH_LIMIT", 5, 1, 50),
    },
  };
}
