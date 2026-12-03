import { describe, expect, it } from "vitest";
import { runAgent } from "../src/agent.js";
import type { AgentEvent } from "../src/events.js";
import { openAICompatibleStream, toChatMessages, toChatTools } from "../src/openai.js";

const sse = (chunks: unknown[]) =>
  new Response(
    [": OPENROUTER PROCESSING", ...chunks.map((c) => `data: ${JSON.stringify(c)}`), "data: [DONE]", ""].join("\n\n"),
    { headers: { "content-type": "text/event-stream" } },
  );

function fakeFetch(responses: Response[]) {
  const bodies: Record<string, any>[] = [];
  const headers: Record<string, string>[] = [];
  const fn = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string));
    headers.push(init.headers as Record<string, string>);
    const r = responses.shift();
    if (!r) throw new Error("no more responses");
    return r;
  }) as unknown as typeof fetch;
  return { fn, bodies, headers };
}

describe("toChatMessages", () => {
  it("maps tool_use to tool_calls and tool_result to tool messages, keeping order", () => {
    const out = toChatMessages({
      system: "be brief",
      messages: [
        { role: "user", content: "weather and 2+2?" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Checking." },
            { type: "tool_use", id: "c1", name: "get_weather", input: { city: "Madrid" } },
            { type: "tool_use", id: "c2", name: "calculator", input: { expression: "2+2" } },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "c1", content: '{"temp":18}' },
            { type: "tool_result", tool_use_id: "c2", content: "bad", is_error: true },
          ],
        },
      ] as any,
    });
    expect(out).toEqual([
      { role: "system", content: "be brief" },
      { role: "user", content: "weather and 2+2?" },
      {
        role: "assistant",
        content: "Checking.",
        tool_calls: [
          { id: "c1", type: "function", function: { name: "get_weather", arguments: '{"city":"Madrid"}' } },
          { id: "c2", type: "function", function: { name: "calculator", arguments: '{"expression":"2+2"}' } },
        ],
      },
      { role: "tool", tool_call_id: "c1", content: '{"temp":18}' },
      { role: "tool", tool_call_id: "c2", content: "Error: bad" },
    ]);
  });

  it("maps tool specs", () => {
    expect(toChatTools([{ name: "t", description: "d", input_schema: { type: "object", properties: {} } }] as any)).toEqual([
      { type: "function", function: { name: "t", description: "d", parameters: { type: "object", properties: {} } } },
    ]);
  });
});

describe("openAICompatibleStream", () => {
  const base = { baseUrl: "https://openrouter.ai/api/v1", apiKey: "k", model: "openrouter/free", fallbackModels: ["m2"], appName: "Pocket Agent" };

  it("streams text and assembles tool calls split across chunks", async () => {
    const { fn, bodies, headers } = fakeFetch([
      sse([
        { model: "nvidia/x:free", choices: [{ delta: { content: "Let me " } }] },
        { choices: [{ delta: { content: "check." } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "get_weather", arguments: '{"ci' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ty":"Madrid"}' } }] }, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 120, completion_tokens: 15 } },
      ]),
    ]);
    const stream = openAICompatibleStream({ ...base, fetch: fn })({
      model: "ignored",
      max_tokens: 16000,
      messages: [{ role: "user", content: "weather?" }],
      tools: [{ name: "get_weather", description: "w", input_schema: { type: "object" } }] as any,
    });
    const deltas: string[] = [];
    stream.on("text", (d) => deltas.push(d));
    const msg = await stream.finalMessage();

    expect(deltas).toEqual(["Let me ", "check."]);
    expect(msg.model).toBe("nvidia/x:free");
    expect(msg.stop_reason).toBe("tool_use");
    expect(msg.usage).toEqual({ input_tokens: 120, output_tokens: 15 });
    expect(msg.content).toMatchObject([
      { type: "text", text: "Let me check." },
      { type: "tool_use", id: "call_1", name: "get_weather", input: { city: "Madrid" } },
    ]);
    expect(bodies[0]).toMatchObject({ model: "openrouter/free", models: ["openrouter/free", "m2"], stream: true, max_tokens: 4096 });
    expect(headers[0]).toMatchObject({ authorization: "Bearer k", "X-Title": "Pocket Agent" });
  });

  it("explains quota errors in plain words", async () => {
    const { fn } = fakeFetch([new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 })]);
    const stream = openAICompatibleStream({ ...base, fetch: fn })({ model: "x", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
    await expect(stream.finalMessage()).rejects.toThrow(/free quota/);
  });

  it("drives the full agent loop: tool call, tool result, final answer", async () => {
    const { fn, bodies } = fakeFetch([
      sse([
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "calculator", arguments: '{"expression":"6*7"}' } }] }, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 50, completion_tokens: 10 } },
      ]),
      sse([
        { model: "openrouter/free", choices: [{ delta: { content: "It's 42." }, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 80, completion_tokens: 5 } },
      ]),
    ]);
    const events: AgentEvent[] = [];
    for await (const e of runAgent([{ role: "user", content: "6*7?" }], openAICompatibleStream({ ...base, fetch: fn }), {
      fetch,
      now: () => new Date(0),
    })) {
      events.push(e);
    }
    expect(events.map((e) => e.type)).toEqual(["tool_call", "tool_result", "text", "done"]);
    expect(events[1]).toMatchObject({ ok: true, output: { result: 42 } });
    expect(events[3]).toMatchObject({ usage: { input: 130, output: 15 }, costUsd: 0 });
    expect(bodies[1]!.messages.at(-1)).toEqual({ role: "tool", tool_call_id: "c1", content: JSON.stringify({ expression: "6*7", result: 42 }) });
  });
});
