// Mirror of server/src/events.ts — keep both in sync.
/** Events streamed to the client as NDJSON (one JSON object per line). */
export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; ok: boolean; output: unknown; ms: number }
  | { type: "done"; stopReason: string | null; usage: { input: number; output: number }; model: string }
  | { type: "error"; message: string }
  /** The run is paused until the app runs these tools and POSTs the results to /chat/continue. */
  | {
      type: "client_tool_request";
      calls: { id: string; name: string; input: unknown }[];
      state: string;
      usage: { input: number; output: number };
    };

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
