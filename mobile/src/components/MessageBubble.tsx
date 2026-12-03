import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Message } from "../chat";
import { colors, radius } from "../theme";
import { Markdown } from "./Markdown";
import { ToolChip } from "./ToolChip";

const formatCost = (usd: number) => (usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`);

export const MessageBubble = memo(function MessageBubble({ message }: { message: Message }) {
  const mine = message.role === "user";
  const typing = message.status === "streaming" && !message.text && message.tools.every((t) => t.status !== "running");
  return (
    <View style={[styles.wrap, mine ? styles.right : styles.left]}>
      {message.tools.map((t) => (
        <ToolChip key={t.id} tool={t} />
      ))}
      {(message.text || typing) && (
        <Pressable
          onLongPress={() => {
            void Clipboard.setStringAsync(message.text);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }}
          style={[styles.bubble, mine ? styles.mine : styles.theirs]}
          accessibilityHint="Long press to copy"
          accessibilityLabel={`${mine ? "You" : "Pocket Agent"}: ${message.text}`}
        >
          {typing ? (
            <Text style={styles.text}>…</Text>
          ) : mine ? (
            <Text style={[styles.text, styles.mineText]}>{message.text}</Text>
          ) : (
            <Markdown text={message.status === "streaming" ? `${message.text} ▍` : message.text} color={colors.text} />
          )}
        </Pressable>
      )}
      {message.status === "error" && <Text style={styles.error}>⚠ {message.error}</Text>}
      {message.usage && (
        <Text style={styles.usage}>
          {message.usage.input} in · {message.usage.output} out tokens
          {message.costUsd != null && ` · ${formatCost(message.costUsd)}`}
        </Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { marginVertical: 6, maxWidth: "88%" },
  left: { alignSelf: "flex-start" },
  right: { alignSelf: "flex-end", alignItems: "flex-end" },
  bubble: { borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { backgroundColor: colors.accent, borderBottomRightRadius: 6 },
  theirs: { backgroundColor: colors.surface, borderBottomLeftRadius: 6 },
  text: { color: colors.text, fontSize: 16, lineHeight: 22 },
  mineText: { color: "#fff" },
  error: { color: colors.error, fontSize: 13, marginTop: 4 },
  usage: { color: colors.muted, fontSize: 11, marginTop: 4 },
});
