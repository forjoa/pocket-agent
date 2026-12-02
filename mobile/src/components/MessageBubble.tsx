import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Message } from "../chat";
import { colors, radius } from "../theme";
import { ToolChip } from "./ToolChip";

export const MessageBubble = memo(function MessageBubble({ message }: { message: Message }) {
  const mine = message.role === "user";
  const typing = message.status === "streaming" && !message.text && message.tools.every((t) => t.status !== "running");
  return (
    <View style={[styles.wrap, mine ? styles.right : styles.left]}>
      {message.tools.map((t) => (
        <ToolChip key={t.id} tool={t} />
      ))}
      {(message.text || typing) && (
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
          <Text style={[styles.text, mine && styles.mineText]} selectable>
            {typing ? "…" : message.text}
            {message.status === "streaming" && message.text ? <Text style={styles.cursor}> ▍</Text> : null}
          </Text>
        </View>
      )}
      {message.status === "error" && <Text style={styles.error}>⚠ {message.error}</Text>}
      {message.usage && (
        <Text style={styles.usage}>
          {message.usage.input} in · {message.usage.output} out tokens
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
  cursor: { color: colors.accent },
  error: { color: colors.error, fontSize: 13, marginTop: 4 },
  usage: { color: colors.muted, fontSize: 11, marginTop: 4 },
});
