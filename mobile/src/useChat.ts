import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { streamChat, type ServerConfig } from "./api";
import { chatReducer, toHistory, type Message } from "./chat";

let counter = 0;
export const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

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
        await streamChat(server, history, (event) => dispatch({ type: "event", replyId, event }), abort.signal);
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
