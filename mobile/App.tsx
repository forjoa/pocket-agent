import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { Message } from "./src/chat";
import { Composer } from "./src/components/Composer";
import { ConversationList } from "./src/components/ConversationList";
import { MessageBubble } from "./src/components/MessageBubble";
import { SettingsSheet } from "./src/components/SettingsSheet";
import { remove, startNew, withMessages, type Conversation } from "./src/conversations";
import { checkHealth, type Health, type ServerConfig } from "./src/api";
import { DEFAULT_SERVER, loadConversations, loadServer, saveConversations, saveServer } from "./src/storage";
import { colors, radius } from "./src/theme";
import { newId, useChat } from "./src/useChat";

/** "Claude" or the free model family, from the server's /health. */
export function modelLabel(h: Health | null | undefined): string {
  if (h === undefined) return "connecting…";
  if (!h) return "offline";
  const model = h.model.replace(/^[a-z-]+:/, "");
  if (model.startsWith("claude")) return "Claude";
  if (model.endsWith(":free") || model === "openrouter/free") return "Free models";
  return model.split("/").pop() ?? model;
}

const SUGGESTIONS = [
  "What's the weather where I am?",
  "What's the weather in Madrid right now?",
  "What is (17.5 * 3)^2 / sqrt(49)?",
  "Who was Ada Lovelace? Keep it short.",
  "What time is it in Tokyo?",
];

export default function App() {
  const [server, setServer] = useState<ServerConfig>({ url: DEFAULT_SERVER, token: "", modelKey: "" });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // undefined while the first check is in flight, null when the server is unreachable.
  const [health, setHealth] = useState<Health | null | undefined>(undefined);

  // What the server runs on, for the header and the "bring your key" hint.
  useEffect(() => {
    let live = true;
    checkHealth(server)
      .then((h) => live && setHealth(h))
      .catch(() => live && setHealth(null));
    return () => {
      live = false;
    };
  }, [server]);
  const needsKey = Boolean(health?.byok && !server.modelKey);

  useEffect(() => {
    void loadServer().then(setServer);
    void loadConversations().then((list) => {
      const next = startNew(list, newId());
      setConversations(next.list);
      setActiveId(list[0]?.id ?? next.activeId);
    });
  }, []);

  const update = useCallback((fn: (list: Conversation[]) => Conversation[]) => {
    setConversations((list) => {
      const next = fn(list);
      void saveConversations(next.filter((c) => c.messages.length > 0));
      return next;
    });
  }, []);

  const active = conversations.find((c) => c.id === activeId);
  const onChange = useCallback(
    (messages: Message[]) => activeId && update((list) => withMessages(list, activeId, messages)),
    [activeId, update],
  );
  const newChat = () => {
    const next = startNew(conversations, newId());
    setConversations(next.list);
    setActiveId(next.activeId);
    setListOpen(false);
  };
  const deleteChat = (id: string) => {
    const rest = remove(conversations, id);
    update(() => rest);
    if (id === activeId) {
      const next = startNew(rest, newId());
      setConversations(next.list);
      setActiveId(rest[0]?.id ?? next.activeId);
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.column}>
      <View style={styles.header}>
        <Pressable onPress={() => setListOpen(true)} hitSlop={12} accessibilityLabel="Chats">
          <Text style={styles.icon}>☰</Text>
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {active?.title ?? "Pocket Agent"}
          </Text>
          <Text style={styles.subtitle}>{busy ? "thinking…" : `${modelLabel(health)} · tools on`}</Text>
        </View>
        <View style={styles.headerRight}>
          <Pressable onPress={newChat} hitSlop={12} accessibilityLabel="New chat">
            <Text style={styles.icon}>＋</Text>
          </Pressable>
          <Pressable onPress={() => setSettingsOpen(true)} hitSlop={12} accessibilityLabel="Settings">
            <Text style={styles.icon}>⚙︎</Text>
          </Pressable>
        </View>
      </View>

      {active && (
        <ChatView
          key={active.id}
          server={server}
          initialMessages={active.messages}
          onChange={onChange}
          onBusyChange={setBusy}
          needsKey={needsKey}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <ConversationList
        visible={listOpen}
        conversations={conversations.filter((c) => c.messages.length > 0)}
        activeId={activeId}
        onSelect={(id) => {
          setActiveId(id);
          setListOpen(false);
        }}
        onDelete={deleteChat}
        onNew={newChat}
        onClose={() => setListOpen(false)}
      />
      <SettingsSheet
        visible={settingsOpen}
        server={server}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setServer(next);
          void saveServer(next);
        }}
        onClear={() => activeId && deleteChat(activeId)}
      />
      </View>
    </SafeAreaView>
  );
}

interface ChatViewProps {
  server: ServerConfig;
  initialMessages: Message[];
  onChange: (messages: Message[]) => void;
  onBusyChange: (busy: boolean) => void;
  needsKey: boolean;
  onOpenSettings: () => void;
}

function ChatView({ server, initialMessages, onChange, onBusyChange, needsKey, onOpenSettings }: ChatViewProps) {
  const { messages, busy, send, stop } = useChat(server, initialMessages, onChange);
  const list = useRef<FlatList>(null);
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);

  // Screen readers don't follow streamed text, so read each reply once it is complete.
  const last = messages.at(-1);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && last?.role === "assistant") {
      AccessibilityInfo.announceForAccessibility(last.status === "error" ? `Error: ${last.error}` : last.text);
    }
    wasBusy.current = busy;
  }, [busy, last]);

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <FlatList
        ref={list}
        style={styles.flex}
        contentContainerStyle={styles.list}
        data={messages}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => <MessageBubble message={item} />}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        keyboardDismissMode="interactive"
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Ask something real.</Text>
            <Text style={styles.emptyText}>The agent can calculate, check the weather, the time and Wikipedia — and use your location or battery when you allow it.</Text>
            {needsKey && (
              <Pressable style={styles.keyBanner} onPress={onOpenSettings} accessibilityRole="button">
                <Text style={styles.keyBannerTitle}>Add your free OpenRouter key to try it</Text>
                <Text style={styles.keyBannerText}>
                  This public demo runs on free models with your own key: create one at openrouter.ai/keys and paste it in Settings. It stays on
                  this device.
                </Text>
              </Pressable>
            )}
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} style={styles.suggestion} onPress={() => send(s)} accessibilityRole="button" accessibilityHint="Sends this question">
                <Text style={styles.suggestionText}>{s}</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      <Composer busy={busy} onSend={send} onStop={stop} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: Platform.OS === "android" ? 32 : 0 },
  // Phone-width column on large screens (web/tablet).
  column: { flex: 1, width: "100%", maxWidth: 820, alignSelf: "center" },
  keyBanner: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: 14, gap: 4, borderWidth: 1, borderColor: colors.accent },
  keyBannerTitle: { color: colors.text, fontWeight: "700", fontSize: 15 },
  keyBannerText: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerCenter: { flex: 1, marginHorizontal: 14 },
  headerRight: { flexDirection: "row", gap: 18 },
  icon: { color: colors.muted, fontSize: 22 },
  title: { color: colors.text, fontSize: 17, fontWeight: "700" },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  list: { padding: 14, flexGrow: 1 },
  empty: { flex: 1, justifyContent: "center", gap: 10, paddingVertical: 40 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: "700" },
  emptyText: { color: colors.muted, fontSize: 15, marginBottom: 8 },
  suggestion: { backgroundColor: colors.surface, borderRadius: 12, padding: 14 },
  suggestionText: { color: colors.text, fontSize: 15 },
});
