import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Composer } from "./src/components/Composer";
import { MessageBubble } from "./src/components/MessageBubble";
import { SettingsSheet } from "./src/components/SettingsSheet";
import { DEFAULT_SERVER, loadServerUrl, saveServerUrl } from "./src/storage";
import { colors } from "./src/theme";
import { useChat } from "./src/useChat";

const SUGGESTIONS = [
  "What's the weather in Madrid right now?",
  "What is (17.5 * 3)^2 / sqrt(49)?",
  "Who was Ada Lovelace? Keep it short.",
  "What time is it in Tokyo?",
];

export default function App() {
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { messages, busy, send, stop, reset } = useChat(serverUrl);
  const list = useRef<FlatList>(null);

  useEffect(() => {
    void loadServerUrl().then(setServerUrl);
  }, []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Pocket Agent</Text>
          <Text style={styles.subtitle}>{busy ? "thinking…" : "Claude · tools on"}</Text>
        </View>
        <Pressable onPress={() => setSettingsOpen(true)} hitSlop={12} accessibilityLabel="Settings">
          <Text style={styles.gear}>⚙︎</Text>
        </Pressable>
      </View>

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
              <Text style={styles.emptyText}>The agent can calculate, check the weather, the time and Wikipedia.</Text>
              {SUGGESTIONS.map((s) => (
                <Pressable key={s} style={styles.suggestion} onPress={() => send(s)}>
                  <Text style={styles.suggestionText}>{s}</Text>
                </Pressable>
              ))}
            </View>
          }
        />
        <Composer busy={busy} onSend={send} onStop={stop} />
      </KeyboardAvoidingView>

      <SettingsSheet
        visible={settingsOpen}
        serverUrl={serverUrl}
        onClose={() => setSettingsOpen(false)}
        onSave={(url) => {
          setServerUrl(url);
          void saveServerUrl(url);
        }}
        onClear={reset}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: Platform.OS === "android" ? 32 : 0 },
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
  title: { color: colors.text, fontSize: 18, fontWeight: "700" },
  subtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  gear: { color: colors.muted, fontSize: 22 },
  list: { padding: 14, flexGrow: 1 },
  empty: { flex: 1, justifyContent: "center", gap: 10, paddingVertical: 40 },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: "700" },
  emptyText: { color: colors.muted, fontSize: 15, marginBottom: 8 },
  suggestion: { backgroundColor: colors.surface, borderRadius: 12, padding: 14 },
  suggestionText: { color: colors.text, fontSize: 15 },
});
