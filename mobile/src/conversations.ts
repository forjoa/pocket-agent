import type { Message } from "./chat";

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  messages: Message[];
}

export const NEW_CHAT_TITLE = "New chat";

/** First user message, trimmed to one short line. */
export function titleFor(messages: Message[]): string {
  const first = messages.find((m) => m.role === "user")?.text.replace(/\s+/g, " ").trim();
  if (!first) return NEW_CHAT_TITLE;
  return first.length > 40 ? `${first.slice(0, 39).trimEnd()}…` : first;
}

export function createConversation(id: string, now = Date.now()): Conversation {
  return { id, title: NEW_CHAT_TITLE, updatedAt: now, messages: [] };
}

/** Replace a conversation's messages, refresh its title, keep the list newest-first. */
export function withMessages(list: Conversation[], id: string, messages: Message[], now = Date.now()): Conversation[] {
  return list
    .map((c) => (c.id === id ? { ...c, messages, title: titleFor(messages), updatedAt: messages === c.messages ? c.updatedAt : now } : c))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function remove(list: Conversation[], id: string): Conversation[] {
  return list.filter((c) => c.id !== id);
}

/** Reuse an existing empty chat instead of piling up blank ones. */
export function startNew(list: Conversation[], id: string, now = Date.now()): { list: Conversation[]; activeId: string } {
  const empty = list.find((c) => c.messages.length === 0);
  if (empty) return { list, activeId: empty.id };
  return { list: [createConversation(id, now), ...list], activeId: id };
}
