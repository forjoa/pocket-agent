import AsyncStorage from "@react-native-async-storage/async-storage";
import { loadConversations } from "../src/storage";

beforeEach(() => AsyncStorage.clear());

it("migrates the single-chat v1 history into one conversation", async () => {
  const v1 = [{ id: "1", role: "user", text: "hello there", tools: [], status: "done" }];
  await AsyncStorage.setItem("pocket-agent/messages/v1", JSON.stringify(v1));

  const list = await loadConversations();

  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ title: "hello there", messages: v1 });
  expect(await AsyncStorage.getItem("pocket-agent/messages/v1")).toBeNull();
  expect(await loadConversations()).toEqual(list);
});

it("starts empty on a fresh install", async () => {
  expect(await loadConversations()).toEqual([]);
});
