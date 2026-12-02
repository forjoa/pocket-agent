import Anthropic from "@anthropic-ai/sdk";
import type { AgentEvent, ChatTurn } from "./events.js";
import { runTool, TOOL_SPECS, type ToolContext } from "./tools.js";

type Params = Anthropic.Beta.MessageCreateParamsStreaming;
type BetaMessage = Anthropic.Beta.BetaMessage;

/** The slice of the SDK stream we depend on, so tests can inject a fake. */
export interface MessageStreamLike {
  on(event: "text", listener: (delta: string) => void): unknown;
  finalMessage(): Promise<BetaMessage>;
}
export type StreamFn = (params: Omit<Params, "stream">) => MessageStreamLike;

export const MODEL = process.env.POCKET_AGENT_MODEL ?? "claude-opus-5-5";
export const MAX_TOOL_ROUNDS = 8;

export const SYSTEM_PROMPT = `You are Pocket Agent, a concise assistant inside a mobile app.
Answers are read on a phone: keep them short, use plain sentences and short lists, no tables.
Use the tools when they make the answer more accurate (math, time, weather, facts). If no tool fits, say what you know and how sure you are.`;

export function anthropicStream(client: Anthropic): StreamFn {
  return (params) => client.beta.messages.stream(params);
}

/**
 * Runs the tool-use loop for one user request and yields events as they happen.
 * The history from the app is plain text; tool calls of the current request are
 * appended (unchanged, thinking blocks included) while the loop runs.
 */
export async function* runAgent(
  history: ChatTurn[],
  stream: StreamFn,
  ctx: ToolContext,
  signal?: AbortSignal,
): AsyncGenerator<AgentEvent> {
  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.content }));
  const usage = { input: 0, output: 0 };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal?.aborted) return;
    const s = stream({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      tools: TOOL_SPECS,
      messages,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });

    // Bridge the callback-based text events into this generator.
    const pending: string[] = [];
    let wake: (() => void) | null = null;
    s.on("text", (delta) => {
      pending.push(delta);
      wake?.();
    });
    let finished = false;
    let message: BetaMessage | undefined;
    let failure: unknown;
    const done = s
      .finalMessage()
      .then((m) => (message = m))
      .catch((e) => (failure = e))
      .finally(() => {
        finished = true;
        wake?.();
      });

    while (!finished || pending.length) {
      if (pending.length) {
        yield { type: "text", delta: pending.splice(0).join("") };
        continue;
      }
      await new Promise<void>((r) => (wake = r));
      wake = null;
    }
    await done;
    if (failure || !message) {
      yield { type: "error", message: failure instanceof Error ? failure.message : "Model request failed" };
      return;
    }

    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;

    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }

    const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (message.stop_reason !== "tool_use" || toolUses.length === 0) {
      yield { type: "done", stopReason: message.stop_reason, usage, model: message.model };
      return;
    }

    messages.push({ role: "assistant", content: message.content });
    for (const t of toolUses) yield { type: "tool_call", id: t.id, name: t.name, input: t.input };

    // Run tools in parallel and return every result in one user message.
    const results = await Promise.all(
      toolUses.map(async (t) => {
        const started = Date.now();
        const r = await runTool(t.name, t.input, ctx);
        return { t, r, ms: Date.now() - started };
      }),
    );
    for (const { t, r, ms } of results) yield { type: "tool_result", id: t.id, ok: r.ok, output: r.output, ms };
    messages.push({
      role: "user",
      content: results.map(({ t, r }) => ({
        type: "tool_result" as const,
        tool_use_id: t.id,
        is_error: !r.ok,
        content: typeof r.output === "string" ? r.output : JSON.stringify(r.output),
      })),
    });
  }
  yield { type: "error", message: `Stopped after ${MAX_TOOL_ROUNDS} tool rounds` };
}
