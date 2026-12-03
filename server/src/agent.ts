import Anthropic from "@anthropic-ai/sdk";
import type { AgentEvent, ChatTurn } from "./events.js";
import { clientToolSpecs, isClientTool } from "./clientTools.js";
import { costUsd } from "./pricing.js";
import type { PausedRun, StateSigner } from "./state.js";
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

export interface RunOptions {
  /** Client tools the app can run on the device. */
  clientTools?: string[];
  /** Needed when clientTools is non-empty, to hand the paused run to the app. */
  signer?: StateSigner;
  signal?: AbortSignal;
}

export function historyToMessages(history: ChatTurn[]): Anthropic.Beta.BetaMessageParam[] {
  return history.map((t) => ({ role: t.role, content: t.content }));
}

export interface ClientToolResult {
  id: string;
  ok: boolean;
  output: unknown;
}

/** Rebuilds the conversation of a paused run with the app's results, in the model's tool order. */
export function resumeMessages(run: PausedRun, results: ClientToolResult[]): Anthropic.Beta.BetaMessageParam[] {
  const content = run.order.map((id): Anthropic.Beta.BetaToolResultBlockParam => {
    const server = run.serverResults.find((r) => r.tool_use_id === id);
    if (server) return server;
    const client = results.find((r) => r.id === id);
    if (!client) return { type: "tool_result", tool_use_id: id, is_error: true, content: "The device returned no result" };
    return {
      type: "tool_result",
      tool_use_id: id,
      is_error: !client.ok,
      content: typeof client.output === "string" ? client.output : JSON.stringify(client.output),
    };
  });
  return [...run.messages, { role: "user", content }];
}

/**
 * Runs the tool-use loop for one user request and yields events as they happen.
 * The history from the app is plain text; tool calls of the current request are
 * appended (unchanged, thinking blocks included) while the loop runs.
 */
export async function* runAgent(
  initial: Anthropic.Beta.BetaMessageParam[],
  stream: StreamFn,
  ctx: ToolContext,
  { clientTools = [], signer, signal }: RunOptions = {},
): AsyncGenerator<AgentEvent> {
  const messages = [...initial];
  const tools = [...TOOL_SPECS, ...(signer ? clientToolSpecs(clientTools) : [])];
  const usage = { input: 0, output: 0 };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal?.aborted) return;
    const s = stream({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      tools,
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
      yield { type: "done", stopReason: message.stop_reason, usage, model: message.model, costUsd: costUsd(message.model, usage) };
      return;
    }

    messages.push({ role: "assistant", content: message.content });
    for (const t of toolUses) yield { type: "tool_call", id: t.id, name: t.name, input: t.input };

    // Run server tools in parallel; client tools are handed to the app below.
    const serverUses = toolUses.filter((t) => !isClientTool(t.name));
    const clientUses = toolUses.filter((t) => isClientTool(t.name));
    const results = await Promise.all(
      serverUses.map(async (t) => {
        const started = Date.now();
        const r = await runTool(t.name, t.input, ctx);
        return { t, r, ms: Date.now() - started };
      }),
    );
    for (const { t, r, ms } of results) yield { type: "tool_result", id: t.id, ok: r.ok, output: r.output, ms };
    const serverResults = results.map(({ t, r }) => ({
      type: "tool_result" as const,
      tool_use_id: t.id,
      is_error: !r.ok,
      content: typeof r.output === "string" ? r.output : JSON.stringify(r.output),
    }));

    if (clientUses.length && signer) {
      const state = signer.sign({
        messages,
        serverResults,
        awaiting: clientUses.map((t) => t.id),
        order: toolUses.map((t) => t.id),
        createdAt: Date.now(),
      });
      yield {
        type: "client_tool_request",
        calls: clientUses.map((t) => ({ id: t.id, name: t.name, input: t.input })),
        state,
        usage,
        costUsd: costUsd(message.model, usage),
      };
      return;
    }
    // Same order as the tool_use blocks, all in one user message.
    messages.push({ role: "user", content: serverResults });
  }
  yield { type: "error", message: `Stopped after ${MAX_TOOL_ROUNDS} tool rounds` };
}
