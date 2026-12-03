import { fetch } from "expo/fetch";
import type { AgentEvent, ChatTurn } from "./events";
import { createNdjsonParser } from "./ndjson";

export interface ServerConfig {
  url: string;
  /** Matches POCKET_AGENT_TOKEN on the server; empty when the server is open. */
  token: string;
}

const base = (s: ServerConfig) => s.url.replace(/\/$/, "");
const auth = (s: ServerConfig): Record<string, string> => (s.token ? { authorization: `Bearer ${s.token}` } : {});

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
  if (res.status === 401) throw new Error("Unauthorized: check the access token in settings");
  if (res.status === 429) throw new Error(`Rate limited: try again in ${res.headers.get("retry-after") ?? "a few"} s`);
  if (!res.ok || !res.body) throw new Error(`Server responded ${res.status}`);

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

export async function checkHealth(server: ServerConfig): Promise<{ model: string; tools: string[] }> {
  const res = await fetch(`${base(server)}/health`);
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return (await res.json()) as { model: string; tools: string[] };
}
