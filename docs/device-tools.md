# Device tools: letting a server-side agent use the phone

Some tools only make sense on the device: the user's location, the battery, later maybe contacts or the calendar.
The agent loop, though, runs on the server, because that is where the API key lives. This document describes how
Pocket Agent lets the model call tools that run on the phone without giving up a stateless server.

## The protocol

```mermaid
sequenceDiagram
    participant App
    participant Server
    participant Claude

    App->>Server: POST /chat {messages, clientTools: ["get_device_location", ...]}
    Server->>Claude: messages + server tools + the client tools the app supports
    Claude-->>Server: tool_use get_device_location, tool_use calculator
    Server->>Server: run calculator now
    Server-->>App: NDJSON: tool_call ×2, tool_result (calculator),<br/>client_tool_request {calls, state (HMAC-signed)}
    Note over App: ask for permission,<br/>run expo-location
    App->>Server: POST /chat/continue {state, results}
    Server->>Server: verify signature and age,<br/>rebuild the turn in the model's tool order
    Server->>Claude: messages + all tool_results in one user message
    Claude-->>Server: "It's 18 °C and sunny in Madrid"
    Server-->>App: NDJSON: text…, done {usage, costUsd}
```

## Design decisions

**The server owns the tool definitions; the app only says which ones it can run.** Tool descriptions are part of the
prompt. Keeping them on the server means one place to tune them, and an old app version simply doesn't advertise a
tool it can't run, so the model never sees it.

**Pause, don't block.** The server could hold the HTTP stream open and wait for the app to answer on another
channel, but that ties the run to one process and one connection. Instead the run *ends* with a
`client_tool_request` event and *resumes* in a new request. Any instance can resume it, and a restart in between
loses nothing.

**The paused conversation travels with the app, signed.** The state contains the full message list, including the
model's thinking blocks, which must be sent back unchanged. It is HMAC-SHA256 signed and expires after 10 minutes, so
the app can carry it but cannot edit the conversation, replay an old pause or forge tool calls. With several
instances, `STATE_SECRET` must be shared; on a single one a random key per process is enough.

**Mixed turns keep the model's order.** When one assistant turn calls both server and client tools, server tools run
immediately (and are streamed to the UI), their results are stored in the state, and on resume every `tool_result`
goes back in a single user message, in the same order as the `tool_use` blocks. A device that returns nothing for a
call produces an `is_error` result instead of a malformed request.

**Failures are data, not exceptions.** A denied permission or a missing sensor becomes an error result the model can
explain ("I couldn't get your location…"). The app caps device rounds per reply, and stopping the reply in the app
aborts before the next `/chat/continue`.

**Privacy by default.** Location is requested only when the model asks for it, through the OS permission prompt, and
coordinates are rounded to about 1 km before leaving the phone.

## Where the code is

| Concern | File |
| --- | --- |
| Client tool definitions | `server/src/clientTools.ts` |
| Pause in the agent loop, `resumeMessages` | `server/src/agent.ts` |
| Signing and verifying state | `server/src/state.ts` |
| `/chat/continue` | `server/src/index.ts` |
| Running tools on the phone | `mobile/src/deviceTools.ts` |
| Resume loop | `runWithDeviceTools` in `mobile/src/useChat.ts` |
| Tests | `server/test/clientTools.test.ts`, `mobile/test/deviceTools.test.ts` |
