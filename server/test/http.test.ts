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
