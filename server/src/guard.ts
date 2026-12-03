import type { MiddlewareHandler } from "hono";

/** Requires `Authorization: Bearer <token>` when a token is configured. */
export function bearerAuth(token: string | undefined): MiddlewareHandler {
  return async (c, next) => {
    if (token && c.req.header("authorization") !== `Bearer ${token}`) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    await next();
  };
}

export interface RateLimitOptions {
  /** Requests allowed per window and client. */
  limit: number;
  windowMs: number;
  now?: () => number;
  /** Body of the 429 response. */
  message?: string;
}

/**
 * Fixed-window, in-memory rate limiter keyed by client IP. Every /chat request costs
 * model tokens, so a leaked URL must not turn into an unbounded bill. Single instance
 * only: put a shared store (Redis) behind it before scaling out.
 */
export function rateLimit({ limit, windowMs, now = Date.now, message = "Too many requests" }: RateLimitOptions): MiddlewareHandler {
  const windows = new Map<string, { start: number; count: number }>();
  return async (c, next) => {
    const t = now();
    // Behind a proxy (Render, Fly, …) the client IP is the first x-forwarded-for entry.
    const key = c.req.header("x-real-ip") || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    let w = windows.get(key);
    if (!w || t - w.start >= windowMs) {
      w = { start: t, count: 0 };
      windows.set(key, w);
      if (windows.size > 10_000) {
        for (const [k, v] of windows) if (t - v.start >= windowMs) windows.delete(k);
      }
    }
    w.count++;
    c.header("x-ratelimit-limit", String(limit));
    c.header("x-ratelimit-remaining", String(Math.max(0, limit - w.count)));
    if (w.count > limit) {
      c.header("retry-after", String(Math.ceil((w.start + windowMs - t) / 1000)));
      return c.json({ error: message }, 429);
    }
    await next();
  };
}
