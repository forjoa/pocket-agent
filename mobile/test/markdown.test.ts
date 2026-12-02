import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "../src/markdown";

describe("parseInline", () => {
  it("parses bold, italic and code spans", () => {
    expect(parseInline("a **b** *c* `d` _e_")).toEqual([
      { kind: "text", text: "a " },
      { kind: "bold", text: "b" },
      { kind: "text", text: " " },
      { kind: "italic", text: "c" },
      { kind: "text", text: " " },
      { kind: "code", text: "d" },
      { kind: "text", text: " " },
      { kind: "italic", text: "e" },
    ]);
  });

  it("leaves unmatched markers and math alone", () => {
    expect(parseInline("2 * 3 * 4")).toEqual([{ kind: "text", text: "2 * 3 * 4" }]);
  });
});

describe("parseMarkdown", () => {
  it("builds paragraphs, headings, lists and code blocks", () => {
    const blocks = parseMarkdown("## Title\nline one\nline two\n\n- a\n- b\n1. x\n\n```\nconst x = 1;\n```");
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "list", "list", "code"]);
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: "a" }], [{ text: "b" }]] });
    expect(blocks[4]).toEqual({ kind: "code", text: "const x = 1;" });
  });

  it("tolerates an unterminated code fence while streaming", () => {
    expect(parseMarkdown("```\npartial")).toEqual([{ kind: "code", text: "partial" }]);
  });
});
