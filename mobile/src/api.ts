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

/** POSTs the conversation and calls `onEvent` for each streamed agent event. */
export async function streamChat(
  server: ServerConfig,
  messages: ChatTurn[],
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${base(server)}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson", ...auth(server) },
    body: JSON.stringify({ messages }),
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

export async function checkHealth(server: ServerConfig): Promise<{ model: string; tools: string[] }> {
  const res = await fetch(`${base(server)}/health`);
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return (await res.json()) as { model: string; tools: string[] };
}
