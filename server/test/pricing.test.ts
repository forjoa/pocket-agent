import { expect, it } from "vitest";
import { costUsd } from "../src/pricing.js";

it("prices known models per million tokens and refuses to guess others", () => {
  expect(costUsd("claude-opus-5-5", { input: 1_000_000, output: 100_000 })).toBeCloseTo(6);
  expect(costUsd("claude-haiku-5-5", { input: 2000, output: 1000 })).toBeCloseTo(0.0007);
  expect(costUsd("some-other-model", { input: 1, output: 1 })).toBeNull();
});
