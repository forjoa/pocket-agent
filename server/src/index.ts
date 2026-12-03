import Anthropic from "@anthropic-ai/sdk";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { stream } from "hono/streaming";
import { z } from "zod";
import { anthropicStream, MODEL, runAgent, type StreamFn } from "./agent.js";
import { bearerAuth, rateLimit, type RateLimitOptions } from "./guard.js";
import { TOOL_SPECS } from "./tools.js";

const ChatBody = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(20_000) }))
    .min(1)
    .max(100)
    .refine((m) => m[m.length - 1]!.role === "user", "The last message must come from the user"),
});

export interface AppOptions {
  /** Shared secret the app must send as a bearer token. Unset = open (local dev). */
  token?: string;
  rateLimit?: RateLimitOptions;
}

export function createApp(streamFn: StreamFn, opts: AppOptions = {}) {
  const app = new Hono();
  app.use("*", cors());
  app.use("/chat", bearerAuth(opts.token));
  app.use("/chat", rateLimit(opts.rateLimit ?? { limit: 20, windowMs: 60_000 }));

  app.get("/health", (c) => c.json({ ok: true, model: MODEL, tools: TOOL_SPECS.map((t) => t.name) }));

  app.post("/chat", async (c) => {
    const parsed = ChatBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400);

    c.header("content-type", "application/x-ndjson");
    c.header("cache-control", "no-cache");
    return stream(c, async (out) => {
      const abort = new AbortController();
      out.onAbort(() => abort.abort());
      for await (const event of runAgent(parsed.data.messages, streamFn, { fetch, now: () => new Date() }, abort.signal)) {
        await out.write(JSON.stringify(event) + "\n");
      }
    });
  });

  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  const port = Number(process.env.PORT ?? 8787);
  const app = createApp(anthropicStream(new Anthropic()), {
    token: process.env.POCKET_AGENT_TOKEN,
    rateLimit: { limit: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 20), windowMs: 60_000 },
  });
  if (!process.env.POCKET_AGENT_TOKEN) console.warn("POCKET_AGENT_TOKEN is not set: /chat is open to anyone who can reach it");
  serve({ fetch: app.fetch, port, hostname: "0.0.0.0" });
  console.log(`pocket-agent server on http://localhost:${port} (model ${MODEL})`);
}
