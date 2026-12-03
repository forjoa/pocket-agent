import type { Message } from "../src/chat";
import { createConversation, NEW_CHAT_TITLE, remove, startNew, titleFor, withMessages } from "../src/conversations";

const msg = (role: "user" | "assistant", text: string): Message => ({ id: text, role, text, tools: [], status: "done" });

describe("titleFor", () => {
  it("uses the first user message, collapsed and shortened", () => {
    expect(titleFor([])).toBe(NEW_CHAT_TITLE);
    expect(titleFor([msg("user", "  What's   the weather\nin Madrid?  ")])).toBe("What's the weather in Madrid?");
    expect(titleFor([msg("user", "x".repeat(80))])).toHaveLength(40);
  });
});

describe("withMessages", () => {
  it("updates title and timestamp and sorts newest first", () => {
    const list = [createConversation("a", 1), createConversation("b", 2)];
    const next = withMessages(list, "a", [msg("user", "hi")], 10);
    expect(next.map((c) => c.id)).toEqual(["a", "b"]);
    expect(next[0]).toMatchObject({ title: "hi", updatedAt: 10 });
  });
});

describe("startNew", () => {
  it("reuses an empty chat instead of creating another one", () => {
    const list = [createConversation("empty", 1)];
    expect(startNew(list, "new")).toEqual({ list, activeId: "empty" });
  });

  it("prepends a new chat when every chat has messages", () => {
    const full = withMessages([createConversation("a", 1)], "a", [msg("user", "hi")], 2);
    const { list, activeId } = startNew(full, "new", 3);
    expect(activeId).toBe("new");
    expect(list.map((c) => c.id)).toEqual(["new", "a"]);
  });
});

it("remove drops a conversation by id", () => {
  expect(remove([createConversation("a"), createConversation("b")], "a").map((c) => c.id)).toEqual(["b"]);
});
