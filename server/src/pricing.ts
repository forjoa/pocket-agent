/** USD per million tokens. Unknown models report no cost rather than a wrong one. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

export function costUsd(model: string, usage: { input: number; output: number }): number | null {
  // OpenRouter's free models (":free" variants and the openrouter/free router) cost nothing.
  if (model.endsWith(":free") || model === "openrouter/free") return 0;
  const price = PRICES[model];
  if (!price) return null;
  return (usage.input * price.input + usage.output * price.output) / 1_000_000;
}
