import type Anthropic from "@anthropic-ai/sdk";

/**
 * Tools that run on the phone, not on the server: the model asks for them, the server
 * pauses and hands the call to the app, and the app continues the run with the result.
 * The server owns the definitions; the app says which ones it can run.
 */
export const CLIENT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "get_device_location",
    description:
      "Get the user's current approximate location from their phone (city, country, coordinates). The user is asked for permission on the device. Use it when the question depends on where the user is, e.g. local weather.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_device_battery",
    description: "Get the phone's battery level (0-100) and whether it is charging.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export const isClientTool = (name: string) => CLIENT_TOOLS.some((t) => t.name === name);

export function clientToolSpecs(supported: string[]): Anthropic.Beta.BetaTool[] {
  return CLIENT_TOOLS.filter((t) => supported.includes(t.name));
}
