import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { historyToMessages, resumeMessages, runAgent, type StreamFn } from "../src/agent.js";
import type { AgentEvent } from "../src/events.js";
import { createApp } from "../src/index.js";
import { StateSigner } from "../src/state.js";

type Block = Anthropic.Beta.BetaContentBlock;
const msg = (content: unknown[], stop_reason: string) =>
  ({ model: "m", content, stop_reason, usage: { input_tokens: 1, output_tokens: 1 } }) as unknown as Anthropic.Beta.BetaMessage;

const toolTurn = msg(
  [
    { type: "tool_use", id: "tu_loc", name: "get_device_location", input: {} },
    { type: "tool_use", id: "tu_calc", name: "calculator", input: { expression: "1+1" } },
  ] as Block[],
  "tool_use",
);

function scripted(turns: Anthropic.Beta.BetaMessage[]) {
  const requests: Parameters<StreamFn>[0][] = [];
  const fn: StreamFn = (params) => {
    requests.push(structuredClone(params));
    const turn = turns[requests.length - 1]!;
    return { on: () => undefined, finalMessage: async () => turn };
  };
  return { fn, requests };
}

const ctx = { fetch: (() => Promise.reject(new Error("offline"))) as typeof fetch, now: () => new Date(0) };
const collect = async (g: AsyncGenerator<AgentEvent>) => {
  const out: AgentEvent[] = [];
  for await (const e of g) out.push(e);
  return out;
};

describe("client tools", () => {
  const signer = new StateSigner("secret");

  it("are only offered when the app supports them", async () => {
    const { fn, requests } = scripted([msg([], "end_turn")]);
    await collect(runAgent(historyToMessages([{ role: "user", content: "hi" }]), fn, ctx, { signer, clientTools: ["get_device_battery"] }));
    const names = requests[0]!.tools!.map((t) => (t as { name: string }).name);
    expect(names).toContain("get_device_battery");
    expect(names).not.toContain("get_device_location");
  });

  it("pause the run, then resume with results in the model's tool order", async () => {
    const { fn } = scripted([toolTurn]);
    const events = await collect(
      runAgent(historyToMessages([{ role: "user", content: "weather here?" }]), fn, ctx, {
        signer,
        clientTools: ["get_device_location"],
      }),
    );
    // The server tool ran right away; the client one is handed to the app.
    expect(events.find((e) => e.type === "tool_result")).toMatchObject({ id: "tu_calc", ok: true });
    const request = events.at(-1) as Extract<AgentEvent, { type: "client_tool_request" }>;
    expect(request.type).toBe("client_tool_request");
    expect(request.calls).toEqual([{ id: "tu_loc", name: "get_device_location", input: {} }]);

    const resumed = resumeMessages(signer.verify(request.state), [{ id: "tu_loc", ok: true, output: { city: "Madrid" } }]);
    const results = resumed.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
    expect(results.map((r) => r.tool_use_id)).toEqual(["tu_loc", "tu_calc"]);
    expect(results[0]).toMatchObject({ is_error: false, content: '{"city":"Madrid"}' });
    expect(resumed[1]).toEqual({ role: "assistant", content: toolTurn.content });
  });

  it("report a missing device result as an error to the model", () => {
    const state = signer.sign({ messages: [], serverResults: [], awaiting: ["a"], order: ["a"], createdAt: Date.now() });
    const content = resumeMessages(signer.verify(state), []).at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
    expect(content[0]!.is_error).toBe(true);
  });
});

describe("StateSigner", () => {
  const run = { messages: [], serverResults: [], awaiting: [], order: [], createdAt: 1000 };

  it("rejects tampered, foreign and expired state", () => {
    const signer = new StateSigner("k1");
    const token = signer.sign(run);
    expect(signer.verify(token, 2000)).toEqual(run);
    const [payload, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...run, awaiting: ["x"] })).toString("base64url");
    expect(() => signer.verify(`${forged}.${mac}`, 2000)).toThrow(/signature/);
    expect(() => new StateSigner("k2").verify(token, 2000)).toThrow(/signature/);
    expect(() => signer.verify(`${payload}.${mac}`, 1000 + 11 * 60_000)).toThrow(/expired/);
  });
});

describe("POST /chat/continue", () => {
  it("resumes a paused run end to end", async () => {
    const { fn, requests } = scripted([toolTurn, msg([{ type: "text", text: "Sunny in Madrid" }], "end_turn")]);
    const app = createApp(fn, { stateSecret: "s" });
    const post = (path: string, body: unknown) =>
      app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const lines = async (res: Response) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l) as AgentEvent);

    const first = await lines(
      await post("/chat", { messages: [{ role: "user", content: "weather here?" }], clientTools: ["get_device_location"] }),
    );
    const pause = first.at(-1) as Extract<AgentEvent, { type: "client_tool_request" }>;
    expect(pause.type).toBe("client_tool_request");

    const second = await lines(
      await post("/chat/continue", { state: pause.state, results: [{ id: "tu_loc", ok: true, output: { city: "Madrid" } }] }),
    );
    expect(second.at(-1)).toMatchObject({ type: "done" });
    expect(requests).toHaveLength(2);

    expect((await post("/chat/continue", { state: "bogus.mac", results: [] })).status).toBe(400);
  });
});
