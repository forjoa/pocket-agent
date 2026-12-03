import { modelLabel } from "../App";

const h = (model: string) => ({ model, tools: [] });

it("names the model family from /health", () => {
  expect(modelLabel(undefined)).toBe("connecting…");
  expect(modelLabel(null)).toBe("offline");
  expect(modelLabel(h("claude-opus-5-5"))).toBe("Claude");
  expect(modelLabel(h("anthropic:claude-opus-5-5"))).toBe("Claude");
  expect(modelLabel(h("openrouter-byok:openrouter/free"))).toBe("Free models");
  expect(modelLabel(h("openrouter:meta/llama-5-70b"))).toBe("llama-5-70b");
});
