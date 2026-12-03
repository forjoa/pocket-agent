import { describe, expect, it } from "vitest";
import type { StreamFn } from "../src/agent.js";
import { createApp } from "../src/index.js";

const done: StreamFn = () => ({
  on: () => undefined,
  finalMessage: async () =>
    ({ model: "m", content: [], stop_reason: "end_turn", usage: { input_tokens: 0, output_tokens: 0 } }) as never,
});

const chat = (app: ReturnType<typeof createApp>, headers: Record<string, string> = {}) =>
  app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
  });

describe("bearer token", () => {
  const app = createApp(done, { token: "s3cret" });

  it("rejects requests without the token", async () => {
    expect((await chat(app)).status).toBe(401);
    expect((await chat(app, { authorization: "Bearer nope" })).status).toBe(401);
  });

  it("accepts the right token and leaves /health public", async () => {
    expect((await chat(app, { authorization: "Bearer s3cret" })).status).toBe(200);
    expect((await app.request("/health")).status).toBe(200);
  });
});

describe("rate limit", () => {
  it("limits per client IP and resets after the window", async () => {
    let t = 0;
    const app = createApp(done, { rateLimit: { limit: 2, windowMs: 1000, now: () => t } });
    const a = { "x-forwarded-for": "1.1.1.1" };

    expect((await chat(app, a)).status).toBe(200);
    expect((await chat(app, a)).status).toBe(200);
    const blocked = await chat(app, a);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("1");
    expect((await chat(app, { "x-forwarded-for": "2.2.2.2, 10.0.0.1" })).status).toBe(200);

    t = 1000;
    expect((await chat(app, a)).status).toBe(200);
  });
});
