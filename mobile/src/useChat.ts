import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { continueChat, streamChat, type ServerConfig } from "./api";
import { runDeviceTool, SUPPORTED_DEVICE_TOOLS } from "./deviceTools";
import type { AgentEvent } from "./events";
import { chatReducer, toHistory, type Message } from "./chat";

let counter = 0;
export const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

const MAX_DEVICE_ROUNDS = 4;

/**
 * Streams a run and, whenever the agent pauses for device tools, runs them here and
 * continues the same run. Tool results are reported as events so the UI shows them.
 */
export async function runWithDeviceTools(
  server: ServerConfig,
  history: Parameters<typeof streamChat>[1],
  onEvent: (e: AgentEvent) => void,
  signal: AbortSignal,
  run = { streamChat, continueChat, runDeviceTool },
): Promise<void> {
  let pause: Extract<AgentEvent, { type: "client_tool_request" }> | undefined;
  const handle = (e: AgentEvent) => {
    if (e.type === "client_tool_request") pause = e;
    onEvent(e);
  };
  await run.streamChat(server, history, SUPPORTED_DEVICE_TOOLS, handle, signal);

  for (let round = 0; pause && round < MAX_DEVICE_ROUNDS; round++) {
    const current: Extract<AgentEvent, { type: "client_tool_request" }> = pause;
    pause = undefined;
    const results = await Promise.all(
      current.calls.map(async (call) => {
        const r = await run.runDeviceTool(call.name);
        onEvent({ type: "tool_result", id: call.id, ok: r.ok, output: r.output, ms: r.ms });
        return { id: call.id, ok: r.ok, output: r.output };
      }),
    );
    if (signal.aborted) return;
    await run.continueChat(server, current.state, results, SUPPORTED_DEVICE_TOOLS, handle, signal);
  }
  if (pause) onEvent({ type: "error", message: "Too many device tool rounds" });
}

/**
 * One conversation's live state. Mount it with a `key` per conversation: it starts from
 * `initialMessages` and reports settled changes (never mid-stream) through `onChange`.
 */
export function useChat(server: ServerConfig, initialMessages: Message[], onChange: (messages: Message[]) => void) {
  const [state, dispatch] = useReducer(chatReducer, initialMessages, (messages) =>
    chatReducer({ messages: [] }, { type: "load", messages }),
  );
  const abortRef = useRef<AbortController | null>(null);
  const busy = state.messages.at(-1)?.status === "streaming";
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!busy) onChangeRef.current(state.messages);
  }, [state.messages, busy]);

  // Leaving the conversation stops its stream.
  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || busy) return;
      const id = newId();
      const replyId = newId();
      const history = [...toHistory(state.messages), { role: "user" as const, content: trimmed }];
      dispatch({ type: "send", id, replyId, text: trimmed });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      const abort = new AbortController();
      abortRef.current = abort;
      try {
        await runWithDeviceTools(server, history, (event) => dispatch({ type: "event", replyId, event }), abort.signal);
        dispatch({ type: "finish", replyId });
      } catch (err) {
        if (!abort.signal.aborted) {
          dispatch({ type: "fail", replyId, error: err instanceof Error ? err.message : String(err) });
        }
      } finally {
        if (abort.signal.aborted) dispatch({ type: "fail", replyId, error: "Stopped" });
        abortRef.current = null;
      }
    },
    [busy, server, state.messages],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const reset = useCallback(() => {
    abortRef.current?.abort();
    dispatch({ type: "reset" });
  }, []);

  return { messages: state.messages, busy, send, stop, reset };
}
