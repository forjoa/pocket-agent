import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { streamChat } from "./api";
import { chatReducer, toHistory } from "./chat";
import { loadMessages, saveMessages } from "./storage";

let counter = 0;
const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function useChat(serverUrl: string) {
  const [state, dispatch] = useReducer(chatReducer, { messages: [] });
  const [loaded, setLoaded] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const busy = state.messages.at(-1)?.status === "streaming";

  useEffect(() => {
    loadMessages()
      .then((messages) => dispatch({ type: "load", messages }))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (loaded && !busy) void saveMessages(state.messages);
  }, [state.messages, loaded, busy]);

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
        await streamChat(serverUrl, history, (event) => dispatch({ type: "event", replyId, event }), abort.signal);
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
    [busy, serverUrl, state.messages],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const reset = useCallback(() => {
    abortRef.current?.abort();
    dispatch({ type: "reset" });
  }, []);

  return { messages: state.messages, busy, send, stop, reset };
}
