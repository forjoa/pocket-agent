import type { AgentEvent, ChatTurn } from "./events";

export interface ToolActivity {
  id: string;
  name: string;
  input: unknown;
  status: "running" | "ok" | "error";
  output?: unknown;
  ms?: number;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: ToolActivity[];
  status: "streaming" | "done" | "error";
  error?: string;
  usage?: { input: number; output: number };
  /** Estimated USD across every leg of the run (device-tool pauses included). */
  costUsd?: number | null;
}

export interface ChatState {
  messages: Message[];
}

export type ChatAction =
  | { type: "send"; id: string; replyId: string; text: string }
  | { type: "event"; replyId: string; event: AgentEvent }
  | { type: "fail"; replyId: string; error: string }
  | { type: "finish"; replyId: string }
  | { type: "load"; messages: Message[] }
  | { type: "reset" };

/** Sums usage and cost over the legs of a run; cost is unknown if any leg's is. */
function addUsage(m: Message, e: { usage: { input: number; output: number }; costUsd: number | null }) {
  const first = m.usage === undefined;
  return {
    usage: { input: (m.usage?.input ?? 0) + e.usage.input, output: (m.usage?.output ?? 0) + e.usage.output },
    costUsd: e.costUsd === null || (!first && m.costUsd == null) ? null : (m.costUsd ?? 0) + e.costUsd,
  };
}

const patch = (state: ChatState, id: string, fn: (m: Message) => Message): ChatState => ({
  messages: state.messages.map((m) => (m.id === id ? fn(m) : m)),
});

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "send":
      return {
        messages: [
          ...state.messages,
          { id: action.id, role: "user", text: action.text, tools: [], status: "done" },
          { id: action.replyId, role: "assistant", text: "", tools: [], status: "streaming" },
        ],
      };
    case "event": {
      const e = action.event;
      return patch(state, action.replyId, (m) => {
        switch (e.type) {
          case "text":
            return { ...m, text: m.text + e.delta };
          case "tool_call":
            return { ...m, tools: [...m.tools, { id: e.id, name: e.name, input: e.input, status: "running" }] };
          case "tool_result":
            return {
              ...m,
              tools: m.tools.map((t) =>
                t.id === e.id ? { ...t, status: e.ok ? "ok" : "error", output: e.output, ms: e.ms } : t,
              ),
            };
          case "done":
            return { ...m, status: "done", ...addUsage(m, e) };
          case "error":
            return { ...m, status: "error", error: e.message };
          case "client_tool_request":
            return { ...m, ...addUsage(m, e) };
        }
      });
    }
    case "fail":
      return patch(state, action.replyId, (m) => ({ ...m, status: "error", error: action.error }));
    case "finish":
      return patch(state, action.replyId, (m) =>
        m.status === "streaming" ? { ...m, status: "error", error: "Connection closed before the reply finished" } : m,
      );
    case "load":
      return { messages: action.messages.map((m) => (m.status === "streaming" ? { ...m, status: "done" } : m)) };
    case "reset":
      return { messages: [] };
  }
}

/** What the server needs: plain text turns, without empty or failed replies. */
export function toHistory(messages: Message[]): ChatTurn[] {
  return messages
    .filter((m) => m.text.trim() && m.status !== "streaming")
    .map((m) => ({ role: m.role, content: m.text }));
}
