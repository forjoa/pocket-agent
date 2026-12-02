import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Message } from "./chat";

const MESSAGES_KEY = "pocket-agent/messages/v1";
const SERVER_KEY = "pocket-agent/server-url";
export const DEFAULT_SERVER = process.env.EXPO_PUBLIC_SERVER_URL ?? "http://localhost:8787";

export async function loadMessages(): Promise<Message[]> {
  const raw = await AsyncStorage.getItem(MESSAGES_KEY);
  return raw ? (JSON.parse(raw) as Message[]) : [];
}
export const saveMessages = (messages: Message[]) => AsyncStorage.setItem(MESSAGES_KEY, JSON.stringify(messages));

export async function loadServerUrl(): Promise<string> {
  return (await AsyncStorage.getItem(SERVER_KEY)) ?? DEFAULT_SERVER;
}
export const saveServerUrl = (url: string) => AsyncStorage.setItem(SERVER_KEY, url);
