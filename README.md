# Pocket Agent

A React Native (Expo) chat app backed by a small **tool-calling agent** built on the Claude API.
Replies stream token by token and render as Markdown (long-press to copy), and every tool the agent uses shows up live as a chip you can tap to see its input and output.

**Live demo:** [pocket-agent-demo.vercel.app](https://pocket-agent-demo.vercel.app) (web build of the same app) talking to
[pocket-agent-api.vercel.app](https://pocket-agent-api.vercel.app/health). The demo runs on **free OpenRouter models**;
if the server has no key configured, paste your own free key from [openrouter.ai/keys](https://openrouter.ai/keys) in
Settings (it stays on your device). Free models are slower and less reliable than Claude; the same code runs on Claude
with `ANTHROPIC_API_KEY`.

<p align="center"><img src="docs/web-demo.png" width="340" alt="Pocket Agent web demo: empty state with suggestions and the bring-your-own-key hint" /></p>

**Providers:** Claude through the Anthropic SDK (default), or any OpenAI-compatible endpoint such as OpenRouter through
a small adapter (`server/src/openai.ts`) that translates tool calls both ways, so the agent loop, device tools and cost
reporting don't change.

```
┌──────────── mobile (Expo / React Native) ────────────┐        ┌──────────── server (Node + Hono) ────────────┐
│ useChat ─ reducer ─ FlatList of bubbles + tool chips │  POST  │ /chat → runAgent()                            │
│ expo/fetch streaming body → NDJSON parser            │ ─────▶ │   ↳ messages.stream (Claude)                  │
│ AsyncStorage: history + server URL                   │ ◀───── │   ↳ tool_use → zod-validate → run in parallel │
└──────────────────────────────────────────────────────┘ NDJSON │   ↳ tool_result → loop until end_turn         │
                                                                └───────────────────────────────────────────────┘
```

## Why it is built this way

- **The API key never ships in the app.** The phone talks to a thin server; the server owns the key and the agent loop.
- **A public endpoint that spends tokens is guarded.** `/chat` requires a shared bearer token (`POCKET_AGENT_TOKEN`, entered once in the app's settings) and is rate limited per client IP (20 req/min by default, `429` + `Retry-After`).
- **Streaming end to end.** The server turns SDK text deltas and tool activity into NDJSON events
  (`text`, `tool_call`, `tool_result`, `done`, `error`); the app reads the response body incrementally with `expo/fetch`.
- **A real agent loop, not a single call.** The model can call several tools in one turn; they run in parallel and all
  results go back in one message. The loop is capped (8 rounds), handles `pause_turn`, and never crashes on a bad tool call:
  invalid input (checked with zod) or a failing API becomes an `is_error` tool result the model can recover from.
- **Tools that run on the phone.** Some tools (`get_device_location`, `get_device_battery`) only make sense on the device.
  The server owns their definitions and offers them only if the app says it can run them. When the model calls one, the
  server runs any server tools of that turn, then **pauses**: it streams a `client_tool_request` with the calls and the
  paused conversation, HMAC-signed so the app can't rewrite it. The app asks for permission, runs the tool, and POSTs
  the results to `/chat/continue`, which rebuilds the turn with every result in the model's original order and keeps
  going. The server stays stateless, so this works across instances and restarts (state expires after 10 minutes). Details and a sequence diagram: [docs/device-tools.md](docs/device-tools.md).
- **Several conversations**, persisted with AsyncStorage (with a migration from the single-chat format), titled from the first question.
- **Testable core.** The agent depends on a tiny `StreamFn` interface, so tests replay scripted model turns without network.
  The app's state lives in a pure reducer and the NDJSON parser is a pure function — both unit tested.
- **Cost is visible.** Every reply shows its tokens and an estimated price (from a per-model price table on the server, summed across device-tool pauses); unknown models show no price rather than a wrong one.
- **Server-side refusal fallback** is enabled (`fallbacks: "default"`), so a declined request is retried on a fallback model instead of failing.

## Tools

| Tool | What it does |
| --- | --- |
| `calculator` | Exact arithmetic with a hand-written recursive-descent parser (no `eval`) |
| `current_time` | Current time in any IANA timezone |
| `get_weather` | Current weather via Open-Meteo (no key needed) |
| `wikipedia_summary` | Short Wikipedia summary to ground factual answers |
| `get_device_location` *(on the phone)* | City-level location via `expo-location`, after the user grants permission |
| `get_device_battery` *(on the phone)* | Battery level and charging state via `expo-battery` |

Adding a tool = one object in `server/src/tools.ts` (JSON schema for the model + zod schema + `run`).

## Run it

```bash
# 1. server
cd server
cp .env.example .env        # add your ANTHROPIC_API_KEY
npm install
node --env-file=.env --import tsx src/index.ts   # or: npm run dev with the key exported

# 2. app
cd ../mobile
npm install
EXPO_PUBLIC_SERVER_URL=http://<your-lan-ip>:8787 npx expo start
```

Scan the QR code with Expo Go.

### Deploy the server

`render.yaml` deploys `server/` as a Docker service on Render with a health check and a generated `POCKET_AGENT_TOKEN`;
set `ANTHROPIC_API_KEY` in the dashboard, then paste the server URL and token into the app's settings.
The `Dockerfile` works on any container host. The server URL can also be changed from the ⚙︎ settings sheet, which has a "Test" button that calls `/health`.

## Tests

```bash
cd server && npm test   # agent loop, tools, calculator, HTTP streaming
cd mobile && npm test   # reducer, NDJSON and Markdown parsers, components (jest-expo + Testing Library)
```

CI runs typecheck and tests for both packages on every push.

## Stack

Expo SDK 58 · React Native 0.88 · TypeScript · Hono · `@anthropic-ai/sdk` · zod · Vitest · Jest + Testing Library
