import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { runAgent, type MessageStreamLike, type StreamFn } from "../src/agent.js";
import type { AgentEvent } from "../src/events.js";

type Block = Anthropic.Beta.BetaContentBlock;

function fakeMessage(content: Block[], stop_reason: string): Anthropic.Beta.BetaMessage {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  } as unknown as Anthropic.Beta.BetaMessage;
}

/** Plays back scripted turns and records every request it receives. */
function scripted(turns: { text?: string[]; message: Anthropic.Beta.BetaMessage }[]) {
  const requests: Parameters<StreamFn>[0][] = [];
  const fn: StreamFn = (params) => {
    requests.push(structuredClone(params));
    const turn = turns[requests.length - 1];
    if (!turn) throw new Error("No more scripted turns");
    let onText: (d: string) => void = () => {};
    const s: MessageStreamLike = {
      on: (_e, l) => (onText = l),
      finalMessage: async () => {
        await Promise.resolve();
        for (const d of turn.text ?? []) onText(d);
        return turn.message;
      },
    };
    return s;
  };
  return { fn, requests };
}

const ctx = { fetch: (() => Promise.reject(new Error("no network in tests"))) as typeof fetch, now: () => new Date(0) };

async function collect(gen: AsyncGenerator<AgentEvent>) {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe("runAgent", () => {
  it("streams text and finishes on end_turn", async () => {
    const { fn } = scripted([
      { text: ["Hel", "lo"], message: fakeMessage([{ type: "text", text: "Hello" } as Block], "end_turn") },
    ]);
    const events = await collect(runAgent([{ role: "user", content: "hi" }], fn, ctx));
    expect(events.filter((e) => e.type === "text").map((e) => (e as { delta: string }).delta).join("")).toBe("Hello");
    expect(events.at(-1)).toMatchObject({ type: "done", stopReason: "end_turn", usage: { input: 10, output: 5 } });
  });

  it("runs tools, returns all results in one user message and loops", async () => {
    const toolTurn = fakeMessage(
      [
        { type: "tool_use", id: "tu_1", name: "calculator", input: { expression: "6 * 7" } } as Block,
        { type: "tool_use", id: "tu_2", name: "current_time", input: { timezone: "UTC" } } as Block,
      ],
      "tool_use",
    );
    const { fn, requests } = scripted([
      { message: toolTurn },
      { text: ["42"], message: fakeMessage([{ type: "text", text: "42" } as Block], "end_turn") },
    ]);
    const events = await collect(runAgent([{ role: "user", content: "6*7?" }], fn, ctx));

    expect(events.filter((e) => e.type === "tool_call")).toHaveLength(2);
    const calc = events.find((e) => e.type === "tool_result" && e.id === "tu_1");
    expect(calc).toMatchObject({ ok: true, output: { result: 42 } });

    const second = requests[1]!;
    expect(second.messages).toHaveLength(3);
    expect(second.messages[1]).toEqual({ role: "assistant", content: toolTurn.content });
    const results = second.messages[2]!.content as Anthropic.Beta.BetaToolResultBlockParam[];
    expect(results.map((r) => r.tool_use_id)).toEqual(["tu_1", "tu_2"]);
    expect(events.at(-1)).toMatchObject({ type: "done", usage: { input: 20, output: 10 } });
  });

  it("reports tool failures to the model instead of crashing", async () => {
    const { fn, requests } = scripted([
      {
        message: fakeMessage(
          [{ type: "tool_use", id: "tu_1", name: "get_weather", input: { city: "Madrid" } } as Block],
          "tool_use",
        ),
      },
      { message: fakeMessage([{ type: "text", text: "Sorry" } as Block], "end_turn") },
    ]);
    const events = await collect(runAgent([{ role: "user", content: "weather?" }], fn, ctx));
    expect(events.find((e) => e.type === "tool_result")).toMatchObject({ ok: false, output: "no network in tests" });
    const result = (requests[1]!.messages[2]!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!;
    expect(result.is_error).toBe(true);
  });

  it("rejects invalid tool input via schema validation", async () => {
    const { fn } = scripted([
      {
        message: fakeMessage([{ type: "tool_use", id: "tu_1", name: "calculator", input: {} } as Block], "tool_use"),
      },
      { message: fakeMessage([], "end_turn") },
    ]);
    const events = await collect(runAgent([{ role: "user", content: "?" }], fn, ctx));
    expect(events.find((e) => e.type === "tool_result")).toMatchObject({ ok: false });
  });

  it("emits an error event when the model request fails", async () => {
    const fn: StreamFn = () => ({ on: () => undefined, finalMessage: () => Promise.reject(new Error("overloaded")) });
    const events = await collect(runAgent([{ role: "user", content: "hi" }], fn, ctx));
    expect(events).toEqual([{ type: "error", message: "overloaded" }]);
  });
});
