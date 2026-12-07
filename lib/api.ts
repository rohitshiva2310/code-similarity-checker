/** Shared helpers for API route handlers. */

/** Error carrying an HTTP status; turned into a JSON response by withErrors. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Wraps a route handler: ApiError → { error } with its status code;
 * any other error is logged and returned as a 500.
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

/** Route context for dynamic `[id]` segments (`params` is a Promise). */
export type IdParams = { params: Promise<{ id: string }> };
