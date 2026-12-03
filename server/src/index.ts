import AnthropicClient from "@anthropic-ai/sdk";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { stream } from "hono/streaming";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { openAICompatibleStream } from "./openai.js";
import { anthropicStream, historyToMessages, MODEL, resumeMessages, runAgent, type StreamFn } from "./agent.js";
import { CLIENT_TOOLS } from "./clientTools.js";
import { StateSigner } from "./state.js";
import { bearerAuth, rateLimit, type RateLimitOptions } from "./guard.js";
import { TOOL_SPECS } from "./tools.js";

const ChatBody = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(20_000) }))
    .min(1)
    .max(100)
    .refine((m) => m[m.length - 1]!.role === "user", "The last message must come from the user"),
  /** Client tools the app can run on the device. */
  clientTools: z.array(z.string()).max(20).default([]),
});

const ContinueBody = z.object({
  state: z.string().min(1),
  results: z.array(z.object({ id: z.string(), ok: z.boolean(), output: z.unknown() })).max(20),
  clientTools: z.array(z.string()).max(20).default([]),
});

export interface AppOptions {
  /** Shared secret the app must send as a bearer token. Unset = open (local dev). */
  token?: string;
  rateLimit?: RateLimitOptions;
  /** HMAC secret for paused-run state; random per process when unset. */
  stateSecret?: string;
  /** Optional second, longer window (e.g. per day) for public demos on free quotas. */
  dailyLimit?: RateLimitOptions;
  /** Shown in /health. */
  model?: string;
}

export function createApp(streamFn: StreamFn, opts: AppOptions = {}) {
  const app = new Hono();
  app.use("*", cors());
  const signer = new StateSigner(opts.stateSecret);
  // "/chat/*" also matches "/chat" itself in Hono
  app.use("/chat/*", bearerAuth(opts.token));
  app.use("/chat/*", rateLimit(opts.rateLimit ?? { limit: 20, windowMs: 60_000 }));
  if (opts.dailyLimit) app.use("/chat/*", rateLimit({ ...opts.dailyLimit, message: "Daily demo limit reached for your network. Try again tomorrow or run your own server." }));

  app.get("/health", (c) =>
    c.json({
      ok: true,
      model: opts.model ?? MODEL,
      tools: TOOL_SPECS.map((t) => t.name),
      clientTools: CLIENT_TOOLS.map((t) => t.name),
    }),
  );

  const run = (messages: Anthropic.Beta.BetaMessageParam[], clientTools: string[]) =>
    async (out: { write(s: string): Promise<unknown>; onAbort(fn: () => void): void }) => {
      const abort = new AbortController();
      out.onAbort(() => abort.abort());
      const events = runAgent(messages, streamFn, { fetch, now: () => new Date() }, { clientTools, signer, signal: abort.signal });
      for await (const event of events) await out.write(JSON.stringify(event) + "\n");
    };

  app.post("/chat", async (c) => {
    const parsed = ChatBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400);
    c.header("content-type", "application/x-ndjson");
    c.header("cache-control", "no-cache");
    return stream(c, run(historyToMessages(parsed.data.messages), parsed.data.clientTools));
  });

  app.post("/chat/continue", async (c) => {
    const parsed = ContinueBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400);
    let paused;
    try {
      paused = signer.verify(parsed.data.state);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Invalid state" }, 400);
    }
    c.header("content-type", "application/x-ndjson");
    c.header("cache-control", "no-cache");
    return stream(c, run(resumeMessages(paused, parsed.data.results), parsed.data.clientTools));
  });

  return app;
}

/** Picks the model provider from the environment: OpenRouter (free models) or Anthropic. */
export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): { stream: StreamFn; model: string; provider: string } {
  if (env.OPENROUTER_API_KEY && env.LLM_PROVIDER !== "anthropic") {
    const model = env.OPENROUTER_MODEL ?? "openrouter/free";
    return {
      provider: "openrouter",
      model,
      stream: openAICompatibleStream({
        baseUrl: env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
        apiKey: env.OPENROUTER_API_KEY,
        model,
        fallbackModels: (env.OPENROUTER_FALLBACK_MODELS ?? "nvidia/nemotron-3.5-super-vl:free").split(",").filter(Boolean),
        appUrl: env.PUBLIC_APP_URL ?? "https://github.com/forjoa/pocket-agent",
        appName: "Pocket Agent",
      }),
    };
  }
  return { provider: "anthropic", model: MODEL, stream: anthropicStream(new AnthropicClient()) };
}

function appFromEnv() {
  const { stream: streamFn, model, provider } = providerFromEnv();
  return createApp(streamFn, {
    token: process.env.POCKET_AGENT_TOKEN,
    stateSecret: process.env.STATE_SECRET,
    rateLimit: { limit: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 20), windowMs: 60_000 },
    dailyLimit: process.env.RATE_LIMIT_PER_DAY ? { limit: Number(process.env.RATE_LIMIT_PER_DAY), windowMs: 86_400_000 } : undefined,
    model: `${provider}:${model}`,
  });
}

const isMain = Boolean(process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!));

// Serverless platforms (Vercel) import the module and use the default export.
const app = isMain || process.env.VERCEL ? appFromEnv() : undefined;
export default app;

if (isMain && app) {
  const port = Number(process.env.PORT ?? 8787);
  if (!process.env.POCKET_AGENT_TOKEN) console.warn("POCKET_AGENT_TOKEN is not set: /chat is open to anyone who can reach it");
  serve({ fetch: app.fetch, port, hostname: "0.0.0.0" });
  console.log(`pocket-agent server on http://localhost:${port}`);
}
