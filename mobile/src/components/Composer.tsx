import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, radius } from "../theme";

interface Props {
  busy: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

export function Composer({ busy, onSend, onStop }: Props) {
  const [text, setText] = useState("");
  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText("");
  };
  return (
    <View style={styles.bar}>
      <TextInput
        accessibilityLabel="Message"
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="Ask anything…"
        placeholderTextColor={colors.muted}
        multiline
        maxLength={4000}
        onSubmitEditing={submit}
        submitBehavior="submit"
        returnKeyType="send"
      />
      <Pressable
        onPress={busy ? onStop : submit}
        style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }, !busy && !text.trim() && styles.disabled]}
        accessibilityLabel={busy ? "Stop" : "Send"}
        accessibilityRole="button"
        accessibilityState={{ disabled: !busy && !text.trim() }}
      >
        <Text style={styles.buttonText}>{busy ? "■" : "↑"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1,
    maxHeight: 140,
    minHeight: 44,
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 16,
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.4 },
  buttonText: { color: "#fff", fontSize: 20, fontWeight: "700" },
});
