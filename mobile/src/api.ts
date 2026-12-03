import { fetch } from "expo/fetch";
import type { AgentEvent, ChatTurn } from "./events";
import { createNdjsonParser } from "./ndjson";

export interface ServerConfig {
  url: string;
  /** Matches POCKET_AGENT_TOKEN on the server; empty when the server is open. */
  token: string;
  /** Visitor's own OpenRouter key, for servers without a model key (public demo). Optional. */
  modelKey?: string;
}

const base = (s: ServerConfig) => s.url.replace(/\/$/, "");
const auth = (s: ServerConfig): Record<string, string> => ({
  ...(s.token && { authorization: `Bearer ${s.token}` }),
  ...(s.modelKey && { "x-openrouter-key": s.modelKey }),
});

/** Readable message for a failed request, using the server's own explanation when it sends one. */
export async function describeHttpError(res: { status: number; headers: { get(k: string): string | null }; json(): Promise<unknown> }) {
  const body = (await res.json().catch(() => null)) as { error?: unknown; code?: string } | null;
  if (res.status === 401 && body?.code === "needs_key") {
    return "This server needs a model key. Open Settings and paste your free OpenRouter key (openrouter.ai/keys).";
  }
  if (res.status === 401) return "Unauthorized: check the access token in settings";
  if (res.status === 429) {
    const why = typeof body?.error === "string" ? body.error : "Rate limited";
    return `${why} (retry in ${res.headers.get("retry-after") ?? "a few"} s)`;
  }
  return `Server responded ${res.status}`;
}

async function postStream(
  server: ServerConfig,
  path: string,
  body: unknown,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${base(server)}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson", ...auth(server) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(await describeHttpError(res));

  const parser = createNdjsonParser<AgentEvent>(onEvent);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.flush();
}

/** Starts a run: POSTs the conversation and streams agent events back. */
export const streamChat = (
  server: ServerConfig,
  messages: ChatTurn[],
  clientTools: string[],
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
) => postStream(server, "/chat", { messages, clientTools }, onEvent, signal);

/** Resumes a run paused on device tools with their results. */
export const continueChat = (
  server: ServerConfig,
  state: string,
  results: { id: string; ok: boolean; output: unknown }[],
  clientTools: string[],
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
) => postStream(server, "/chat/continue", { state, results, clientTools }, onEvent, signal);

export interface Health {
  model: string;
  tools: string[];
  /** True when the server has no model key and needs the visitor's. */
  byok?: boolean;
}

export async function checkHealth(server: ServerConfig): Promise<Health> {
  const res = await fetch(`${base(server)}/health`);
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return (await res.json()) as Health;
}
