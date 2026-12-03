import type Anthropic from "@anthropic-ai/sdk";
import type { MessageStreamLike, StreamFn } from "./agent.js";

/**
 * Runs the agent on any OpenAI-compatible chat completions endpoint (OpenRouter, a local
 * model server, …) by translating the Anthropic-shaped request the agent loop builds and
 * turning the streamed reply back into an Anthropic-shaped message. The agent loop, tools,
 * device-tool pauses and tests stay provider-agnostic.
 */
export interface OpenAICompatibleOptions {
  baseUrl: string;
  apiKey: string;
  /** Model id, e.g. "openrouter/free". */
  model: string;
  /** Tried in order when the first model is unavailable (OpenRouter `models`). */
  fallbackModels?: string[];
  /** Sent as HTTP-Referer / X-Title so the app shows up in OpenRouter rankings. */
  appUrl?: string;
  appName?: string;
  fetch?: typeof fetch;
}

type Params = Parameters<StreamFn>[0];
type BetaMessage = Anthropic.Beta.BetaMessage;

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b: { type?: string; text?: string }) => (b.type === "text" ? (b.text ?? "") : JSON.stringify(b)))
      .join("\n");
  }
  return content == null ? "" : JSON.stringify(content);
};

/** Anthropic messages → OpenAI chat messages (tool_use → tool_calls, tool_result → role "tool"). */
export function toChatMessages(params: Pick<Params, "system" | "messages">): ChatMessage[] {
  const out: ChatMessage[] = [];
  if (params.system) out.push({ role: "system", content: textOf(params.system) });
  for (const m of params.messages) {
    if (typeof m.content === "string") {
      out.push({ role: m.role, content: m.content });
      continue;
    }
    const blocks = m.content as unknown as { type: string; [k: string]: unknown }[];
    if (m.role === "assistant") {
      const text = blocks.filter((b) => b.type === "text").map((b) => b.text as string).join("");
      const calls = blocks
        .filter((b) => b.type === "tool_use")
        .map((b) => ({
          id: b.id as string,
          type: "function" as const,
          function: { name: b.name as string, arguments: JSON.stringify(b.input ?? {}) },
        }));
      out.push({ role: "assistant", content: text || null, ...(calls.length && { tool_calls: calls }) });
      continue;
    }
    // User turn: tool results first (they must follow the assistant's tool_calls), then any text.
    for (const b of blocks.filter((x) => x.type === "tool_result")) {
      const content = textOf(b.content);
      out.push({ role: "tool", tool_call_id: b.tool_use_id as string, content: b.is_error ? `Error: ${content}` : content });
    }
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text as string).join("\n");
    if (text) out.push({ role: "user", content: text });
  }
  return out;
}

export function toChatTools(tools: Params["tools"]) {
  return (tools ?? []).map((t) => {
    const tool = t as { name: string; description?: string; input_schema: unknown };
    return { type: "function" as const, function: { name: tool.name, description: tool.description ?? "", parameters: tool.input_schema } };
  });
}

const STOP: Record<string, BetaMessage["stop_reason"]> = {
  tool_calls: "tool_use",
  length: "max_tokens",
  stop: "end_turn",
  content_filter: "refusal",
};

/** Turns an HTTP error body into a message that makes sense to the person using the app. */
async function describeError(res: Response): Promise<string> {
  let detail = "";
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    detail = body.error?.message ?? "";
  } catch {
    // not JSON
  }
  if (res.status === 429) return "The free model is busy or today's free quota is used up. Please try again in a few minutes.";
  if (res.status === 401 || res.status === 403) return "The server's model key is invalid or out of credit.";
  return `Model provider error ${res.status}${detail ? `: ${detail}` : ""}`;
}

export function openAICompatibleStream(opts: OpenAICompatibleOptions): StreamFn {
  const doFetch = opts.fetch ?? fetch;
  return (params): MessageStreamLike => {
    const listeners: ((delta: string) => void)[] = [];
    const final = (async (): Promise<BetaMessage> => {
      await Promise.resolve(); // let the caller attach listeners first
      const res = await doFetch(`${opts.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${opts.apiKey}`,
          "content-type": "application/json",
          ...(opts.appUrl && { "HTTP-Referer": opts.appUrl }),
          ...(opts.appName && { "X-Title": opts.appName }),
        },
        body: JSON.stringify({
          model: opts.model,
          ...(opts.fallbackModels?.length && { models: [opts.model, ...opts.fallbackModels] }),
          messages: toChatMessages(params),
          tools: params.tools?.length ? toChatTools(params.tools) : undefined,
          max_tokens: Math.min(params.max_tokens, 4096),
          stream: true,
          stream_options: { include_usage: true },
        }),
      });
      if (!res.ok || !res.body) throw new Error(await describeError(res));

      let text = "";
      let model = opts.model;
      let finish = "stop";
      let usage = { input_tokens: 0, output_tokens: 0 };
      const calls: { id: string; name: string; args: string }[] = [];

      const decoder = new TextDecoder();
      let buf = "";
      const reader = res.body.getReader();
      const handle = (line: string) => {
        if (!line.startsWith("data:")) return; // comments (": OPENROUTER PROCESSING") and blanks
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        const chunk = JSON.parse(data) as {
          model?: string;
          error?: { message?: string };
          choices?: { delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        if (chunk.error) throw new Error(chunk.error.message ?? "Model provider error");
        if (chunk.model) model = chunk.model;
        if (chunk.usage) usage = { input_tokens: chunk.usage.prompt_tokens ?? 0, output_tokens: chunk.usage.completion_tokens ?? 0 };
        for (const choice of chunk.choices ?? []) {
          const delta = choice.delta;
          if (delta?.content) {
            text += delta.content;
            for (const l of listeners) l(delta.content);
          }
          for (const tc of delta?.tool_calls ?? []) {
            const call = (calls[tc.index] ??= { id: "", name: "", args: "" });
            if (tc.id) call.id = tc.id;
            if (tc.function?.name) call.name += tc.function.name;
            if (tc.function?.arguments) call.args += tc.function.arguments;
          }
          if (choice.finish_reason) finish = choice.finish_reason;
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          handle(buf.slice(0, i).replace(/\r$/, ""));
          buf = buf.slice(i + 1);
        }
      }
      if (buf.trim()) handle(buf.trim());

      const toolUses = calls.filter(Boolean).map((c, i) => {
        let input: unknown = {};
        try {
          input = c.args ? JSON.parse(c.args) : {};
        } catch {
          input = { _raw: c.args }; // the tool's own validation reports it back to the model
        }
        return { type: "tool_use", id: c.id || `call_${i}`, name: c.name, input };
      });
      const content = [...(text ? [{ type: "text", text, citations: null }] : []), ...toolUses];
      return {
        id: `msg_${Date.now().toString(36)}`,
        type: "message",
        role: "assistant",
        model,
        content,
        // Some providers report "stop" even when they called tools.
        stop_reason: toolUses.length ? "tool_use" : (STOP[finish] ?? "end_turn"),
        stop_sequence: null,
        usage,
      } as unknown as BetaMessage;
    })();
    final.catch(() => {}); // surfaced through finalMessage()
    return {
      on: (_event, listener) => {
        listeners.push(listener);
      },
      finalMessage: () => final,
    };
  };
}
