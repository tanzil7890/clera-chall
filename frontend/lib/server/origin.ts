import "server-only";

/**
 * The routes that change something are for this dashboard only. A request
 * from another site carries an Origin header that is not ours: it is refused.
 * Returns the refusal, or null when the request may go on.
 */
export function refuseCrossOrigin(request: Request): Response | null {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) {
    return Response.json({ error: "Cross-origin requests are not allowed" }, {
      status: 403,
    });
  }
  return null;
}
