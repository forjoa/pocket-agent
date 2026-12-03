import type { AgentEvent } from "../src/events";
import { runWithDeviceTools } from "../src/useChat";

jest.mock("expo-location", () => ({}));
jest.mock("expo-battery", () => ({}));

const server = { url: "http://x", token: "" };

it("runs requested device tools and continues the same run", async () => {
  const events: AgentEvent[] = [];
  const continueChat = jest.fn(async (_s, state: string, results, _tools, onEvent: (e: AgentEvent) => void) => {
    expect(state).toBe("signed");
    expect(results).toEqual([{ id: "tu_1", ok: true, output: { city: "Madrid" } }]);
    onEvent({ type: "text", delta: "Sunny" });
    onEvent({ type: "done", stopReason: "end_turn", usage: { input: 1, output: 1 }, model: "m", costUsd: 0.001 });
  });
  await runWithDeviceTools(server, [{ role: "user", content: "weather here?" }], (e) => events.push(e), new AbortController().signal, {
    streamChat: jest.fn(async (_s, _h, tools: string[], onEvent: (e: AgentEvent) => void) => {
      expect(tools).toEqual(["get_device_location", "get_device_battery"]);
      onEvent({ type: "tool_call", id: "tu_1", name: "get_device_location", input: {} });
      onEvent({ type: "client_tool_request", calls: [{ id: "tu_1", name: "get_device_location", input: {} }], state: "signed", usage: { input: 1, output: 1 }, costUsd: 0.001 });
    }),
    continueChat,
    runDeviceTool: jest.fn(async () => ({ ok: true, output: { city: "Madrid" }, ms: 5 })),
  });

  expect(continueChat).toHaveBeenCalledTimes(1);
  expect(events.map((e) => e.type)).toEqual(["tool_call", "client_tool_request", "tool_result", "text", "done"]);
  expect(events[2]).toMatchObject({ id: "tu_1", ok: true, ms: 5 });
});

it("does not continue after the user stops", async () => {
  const abort = new AbortController();
  const continueChat = jest.fn();
  await runWithDeviceTools(server, [], () => undefined, abort.signal, {
    streamChat: jest.fn(async (_s, _h, _t, onEvent: (e: AgentEvent) => void) =>
      onEvent({ type: "client_tool_request", calls: [{ id: "a", name: "get_device_battery", input: {} }], state: "s", usage: { input: 0, output: 0 }, costUsd: 0 }),
    ),
    continueChat,
    runDeviceTool: jest.fn(async () => {
      abort.abort();
      return { ok: true, output: 50, ms: 1 };
    }),
  });
  expect(continueChat).not.toHaveBeenCalled();
});
