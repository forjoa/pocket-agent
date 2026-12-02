import { fetch } from "expo/fetch";
import type { AgentEvent, ChatTurn } from "./events";
import { createNdjsonParser } from "./ndjson";

/** POSTs the conversation and calls `onEvent` for each streamed agent event. */
export async function streamChat(
  serverUrl: string,
  messages: ChatTurn[],
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${serverUrl.replace(/\/$/, "")}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson" },
    body: JSON.stringify({ messages }),
    signal,
  });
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

export async function checkHealth(serverUrl: string): Promise<{ model: string; tools: string[] }> {
  const res = await fetch(`${serverUrl.replace(/\/$/, "")}/health`);
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return (await res.json()) as { model: string; tools: string[] };
}
