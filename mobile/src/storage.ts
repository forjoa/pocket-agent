import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Message } from "./chat";
import { titleFor, type Conversation } from "./conversations";

const MESSAGES_KEY = "pocket-agent/messages/v1";
const SERVER_KEY = "pocket-agent/server-url";
export const DEFAULT_SERVER = process.env.EXPO_PUBLIC_SERVER_URL ?? "http://localhost:8787";

const CONVERSATIONS_KEY = "pocket-agent/conversations/v2";

/** Loads all conversations, migrating the single-chat v1 history on first run. */
export async function loadConversations(): Promise<Conversation[]> {
  const raw = await AsyncStorage.getItem(CONVERSATIONS_KEY);
  if (raw) return JSON.parse(raw) as Conversation[];
  const legacy = await AsyncStorage.getItem(MESSAGES_KEY);
  if (!legacy) return [];
  const messages = JSON.parse(legacy) as Message[];
  const migrated = messages.length ? [{ id: "legacy", title: titleFor(messages), updatedAt: Date.now(), messages }] : [];
  await saveConversations(migrated);
  await AsyncStorage.removeItem(MESSAGES_KEY);
  return migrated;
}
export const saveConversations = (list: Conversation[]) => AsyncStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(list));

export async function loadServerUrl(): Promise<string> {
  return (await AsyncStorage.getItem(SERVER_KEY)) ?? DEFAULT_SERVER;
}
export const saveServerUrl = (url: string) => AsyncStorage.setItem(SERVER_KEY, url);
