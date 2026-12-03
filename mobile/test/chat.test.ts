import { chatReducer, toHistory, type ChatState } from "../src/chat";
import { createNdjsonParser } from "../src/ndjson";

describe("createNdjsonParser", () => {
  it("handles objects split across chunks and several per chunk", () => {
    const out: unknown[] = [];
    const p = createNdjsonParser((v) => out.push(v));
    p.push('{"a":1}\n{"b"');
    p.push(':2}\n{"c":3}');
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
    p.flush();
    expect(out).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }]);
  });
});

describe("chatReducer", () => {
  const sent = chatReducer({ messages: [] }, { type: "send", id: "u1", replyId: "a1", text: "hi" });

  it("adds the user message and a streaming reply", () => {
    expect(sent.messages.map((m) => [m.role, m.status])).toEqual([
      ["user", "done"],
      ["assistant", "streaming"],
    ]);
  });

  it("applies text, tool and done events", () => {
    let s: ChatState = sent;
    const ev = (event: Parameters<typeof chatReducer>[1] & { type: "event" }) => (s = chatReducer(s, event));
    ev({ type: "event", replyId: "a1", event: { type: "tool_call", id: "t1", name: "calculator", input: {} } });
    ev({ type: "event", replyId: "a1", event: { type: "tool_result", id: "t1", ok: true, output: 42, ms: 3 } });
    ev({ type: "event", replyId: "a1", event: { type: "text", delta: "4" } });
    ev({ type: "event", replyId: "a1", event: { type: "text", delta: "2" } });
    ev({ type: "event", replyId: "a1", event: { type: "done", stopReason: "end_turn", usage: { input: 1, output: 2 }, model: "m", costUsd: 0.002 } });
    const reply = s.messages[1]!;
    expect(reply).toMatchObject({ text: "42", status: "done", tools: [{ status: "ok", output: 42, ms: 3 }] });
  });

  it("marks an unfinished reply as an error on finish", () => {
    const s = chatReducer(sent, { type: "finish", replyId: "a1" });
    expect(s.messages[1]!.status).toBe("error");
  });

  it("toHistory drops empty and streaming replies", () => {
    expect(toHistory(sent.messages)).toEqual([{ role: "user", content: "hi" }]);
  });
});

describe("usage and cost", () => {
  const send = chatReducer({ messages: [] }, { type: "send", id: "u", replyId: "a", text: "weather here?" });
  const ev = (s: ChatState, event: Parameters<typeof chatReducer>[1] & { type: "event" }) => chatReducer(s, event);

  it("adds up the legs of a run paused for device tools", () => {
    let s = ev(send, { type: "event", replyId: "a", event: { type: "client_tool_request", calls: [], state: "x", usage: { input: 100, output: 10 }, costUsd: 0.0006 } });
    s = ev(s, { type: "event", replyId: "a", event: { type: "done", stopReason: "end_turn", usage: { input: 200, output: 20 }, model: "m", costUsd: 0.0012 } });
    expect(s.messages[1]).toMatchObject({ usage: { input: 300, output: 30 } });
    expect(s.messages[1]!.costUsd).toBeCloseTo(0.0018);
  });

  it("reports no cost when a leg has no known price", () => {
    const s = ev(send, { type: "event", replyId: "a", event: { type: "done", stopReason: "end_turn", usage: { input: 1, output: 1 }, model: "m", costUsd: null } });
    expect(s.messages[1]!.costUsd).toBeNull();
  });
});
