import { describe, expect, it } from "vitest";
import { evaluate } from "../src/calc.js";

describe("evaluate", () => {
  it.each([
    ["1 + 2 * 3", 7],
    ["(1 + 2) * 3", 9],
    ["2 ^ 3 ^ 2", 512],
    ["-4 + 10", 6],
    ["sqrt(16) + abs(-2)", 6],
    ["10 % 4", 2],
    ["1_000 / 4", 250],
    ["round(pi * 100)", 314],
  ])("%s = %d", (expr, expected) => {
    expect(evaluate(expr)).toBeCloseTo(expected);
  });

  it.each(["1 / 0", "2 +", "foo(1)", "process.exit()", "1 2", "(1 + 2"])("rejects %s", (expr) => {
    expect(() => evaluate(expr)).toThrow();
  });
});
