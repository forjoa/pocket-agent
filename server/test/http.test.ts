import { describe, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import type { StreamFn } from "../src/agent.js";

const echo: StreamFn = () => ({
  on: (_e, l) => {
    queueMicrotask(() => l("pong"));
  },
  finalMessage: async () => {
    await new Promise((r) => setTimeout(r, 0));
    return {
      model: "claude-opus-5-5",
      content: [{ type: "text", text: "pong" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    } as never;
  },
});

describe("HTTP API", () => {
  const app = createApp(echo);

  it("GET /health lists tools", async () => {
    const res = await app.request("/health");
    expect(await res.json()).toMatchObject({ ok: true, tools: expect.arrayContaining(["calculator"]) });
  });

  it("POST /chat streams NDJSON events", async () => {
    const res = await app.request("/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "ping" }] }),
    });
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0]).toEqual({ type: "text", delta: "pong" });
    expect(lines.at(-1)).toMatchObject({ type: "done" });
  });

  it("POST /chat validates the body", async () => {
    const res = await app.request("/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "assistant", content: "x" }] }),
    });
    expect(res.status).toBe(400);
  });
});

describe("public demo setup", () => {
  it("applies a daily limit on top of the per-minute one, with a clear message", async () => {
    const app = createApp(echo, { rateLimit: { limit: 100, windowMs: 60_000 }, dailyLimit: { limit: 1, windowMs: 86_400_000 } });
    const post = () =>
      app.request("/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "1.2.3.4" },
        body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
      });
    expect((await post()).status).toBe(200);
    const blocked = await post();
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { error: string }).error).toMatch(/Daily demo limit/);
  });

  it("chooses OpenRouter when its key is set", async () => {
    const { providerFromEnv } = await import("../src/index.js");
    expect(providerFromEnv({ OPENROUTER_API_KEY: "k" } as NodeJS.ProcessEnv)).toMatchObject({ provider: "openrouter", model: "openrouter/free" });
    expect(providerFromEnv({ OPENROUTER_API_KEY: "k", LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "a" } as NodeJS.ProcessEnv).provider).toBe("anthropic");
  });
});

describe("bring your own key", () => {
  const body = JSON.stringify({ messages: [{ role: "user", content: "hi" }] });

  it("asks for a key when the server has none", async () => {
    const app = createApp(null, { byok: () => echo });
    const res = await app.request("/chat", { method: "POST", headers: { "content-type": "application/json" }, body });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "needs_key" });
    expect(await (await app.request("/health")).json()).toMatchObject({ byok: true });
  });

  it("uses the caller's key when the server has none, and its own key otherwise", async () => {
    const seen: string[] = [];
    const byok = (key: string) => {
      seen.push(key);
      return echo;
    };
    const headers = { "content-type": "application/json", "x-openrouter-key": " sk-or-v1-abc " };
    expect((await createApp(null, { byok }).request("/chat", { method: "POST", headers, body })).status).toBe(200);
    expect(seen).toEqual(["sk-or-v1-abc"]);
    expect((await createApp(echo, { byok }).request("/chat", { method: "POST", headers, body })).status).toBe(200);
    expect(seen).toHaveLength(1);
  });
});
