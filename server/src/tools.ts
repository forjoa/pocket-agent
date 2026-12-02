import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { evaluate } from "./calc.js";

type Fetch = typeof fetch;

export interface ToolContext {
  fetch: Fetch;
  now: () => Date;
}

interface ToolDef<S extends z.ZodTypeAny> {
  spec: Anthropic.Beta.BetaTool;
  schema: S;
  run: (input: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
}

const define = <S extends z.ZodTypeAny>(t: ToolDef<S>) => t;

const calculator = define({
  schema: z.object({ expression: z.string().min(1) }),
  spec: {
    name: "calculator",
    description:
      "Evaluate an arithmetic expression exactly. Supports + - * / % ^, parentheses, sqrt, abs, ln, log, sin, cos, tan, round, pi, e. Use it for any non-trivial math instead of computing in your head.",
    input_schema: {
      type: "object",
      properties: { expression: { type: "string", description: "e.g. (12.5 * 3) ^ 2 / sqrt(16)" } },
      required: ["expression"],
      additionalProperties: false,
    },
    strict: true,
  },
  run: async ({ expression }) => ({ expression, result: evaluate(expression) }),
});

const currentTime = define({
  schema: z.object({ timezone: z.string().optional() }),
  spec: {
    name: "current_time",
    description: "Get the current date and time, optionally in an IANA timezone such as Europe/Madrid.",
    input_schema: {
      type: "object",
      properties: { timezone: { type: "string" } },
      additionalProperties: false,
    },
  },
  run: async ({ timezone }, ctx) => {
    const now = ctx.now();
    const tz = timezone ?? "UTC";
    return {
      iso: now.toISOString(),
      timezone: tz,
      local: new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "long", timeZone: tz }).format(now),
    };
  },
});

const weather = define({
  schema: z.object({ city: z.string().min(1) }),
  spec: {
    name: "get_weather",
    description: "Current weather for a city (temperature in °C, wind in km/h). Data from Open-Meteo.",
    input_schema: {
      type: "object",
      properties: { city: { type: "string", description: "City name, e.g. Madrid" } },
      required: ["city"],
      additionalProperties: false,
    },
    strict: true,
  },
  run: async ({ city }, ctx) => {
    const geoRes = await ctx.fetch(
      `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`,
    );
    const geo = (await geoRes.json()) as { results?: { name: string; country: string; latitude: number; longitude: number }[] };
    const place = geo.results?.[0];
    if (!place) throw new Error(`City not found: ${city}`);
    const wRes = await ctx.fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,wind_speed_10m,weather_code`,
    );
    const w = (await wRes.json()) as { current: Record<string, number | string> };
    return { place: `${place.name}, ${place.country}`, ...w.current };
  },
});

const wikipedia = define({
  schema: z.object({ topic: z.string().min(1), lang: z.string().length(2).optional() }),
  spec: {
    name: "wikipedia_summary",
    description: "Fetch the short Wikipedia summary of a topic. Use it to ground factual answers.",
    input_schema: {
      type: "object",
      properties: {
        topic: { type: "string" },
        lang: { type: "string", description: "Two-letter Wikipedia language code, default en" },
      },
      required: ["topic"],
      additionalProperties: false,
    },
  },
  run: async ({ topic, lang }, ctx) => {
    const res = await ctx.fetch(
      `https://${lang ?? "en"}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic.replaceAll(" ", "_"))}`,
      { headers: { "user-agent": "pocket-agent/0.1 (demo app)" } },
    );
    if (!res.ok) throw new Error(`Wikipedia returned ${res.status} for "${topic}"`);
    const data = (await res.json()) as { title: string; extract: string; content_urls?: { desktop?: { page?: string } } };
    return { title: data.title, extract: data.extract, url: data.content_urls?.desktop?.page };
  },
});

export const TOOLS = [calculator, currentTime, weather, wikipedia] as const;
export const TOOL_SPECS: Anthropic.Beta.BetaTool[] = TOOLS.map((t) => t.spec);

/** Validate and run a tool call. Never throws: errors become `is_error` results. */
export async function runTool(
  name: string,
  input: unknown,
  ctx: ToolContext,
): Promise<{ ok: boolean; output: unknown }> {
  const tool = TOOLS.find((t) => t.spec.name === name);
  if (!tool) return { ok: false, output: `Unknown tool: ${name}` };
  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) return { ok: false, output: `Invalid input: ${parsed.error.message}` };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { ok: true, output: await tool.run(parsed.data as any, ctx) };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}
