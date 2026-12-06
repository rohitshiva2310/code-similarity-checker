/**
 * lib/api.ts — small helpers shared by every API route.
 */

/** Throw this anywhere inside a route to send a clean error to the browser. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Wraps a route handler so that:
 *  - ApiError  → { error: "message" } with that status code (400, 404, …)
 *  - any other crash → 500 + the real error printed in your terminal
 */
export function withErrors<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      if (err instanceof ApiError) {
        return Response.json({ error: err.message }, { status: err.status });
      }
      console.error("[API error]", err);
      return Response.json({ error: "Internal server error" }, { status: 500 });
    }
  };
}

/** Next.js 16: route `params` is a Promise. This is its type for `[id]` routes. */
export type IdParams = { params: Promise<{ id: string }> };
