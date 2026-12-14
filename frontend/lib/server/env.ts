import "server-only";

/**
 * Server-side configuration, read from process.env on every call so that an
 * edited .env.local takes effect without a rebuild. Nothing here carries the
 * NEXT_PUBLIC_ prefix: none of it reaches the browser.
 */
export interface ServerEnv {
  surreal: {
    url: string;
    namespace: string;
    database: string;
    username: string;
    password: string;
  };
  functionsUrl: string;
  /** Sent as a bearer token when the edge functions verify JWTs. */
  anonKey: string | undefined;
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Copy frontend/.env.example to frontend/.env.local and fill it in.`,
    );
  }
  return value;
}

export function readServerEnv(): ServerEnv {
  return {
    surreal: {
      url: required("SURREAL_URL"),
      namespace: required("SURREAL_NAMESPACE"),
      database: required("SURREAL_DATABASE"),
      username: required("SURREAL_DASHBOARD_USER"),
      password: required("SURREAL_DASHBOARD_PASS"),
    },
    functionsUrl: required("SUPABASE_FUNCTIONS_URL").replace(/\/+$/, ""),
    anonKey: process.env.SUPABASE_ANON_KEY?.trim() || undefined,
  };
}
