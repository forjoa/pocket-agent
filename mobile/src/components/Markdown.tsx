import { memo, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { parseMarkdown, type Inline } from "../markdown";
import { colors, radius } from "../theme";

function Inlines({ inlines }: { inlines: Inline[] }) {
  return inlines.map((s, i) => (
    <Text key={i} style={s.kind === "bold" ? styles.bold : s.kind === "italic" ? styles.italic : s.kind === "code" ? styles.inlineCode : undefined}>
      {s.text}
    </Text>
  ));
}

export const Markdown = memo(function Markdown({ text, color }: { text: string; color: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <View style={styles.root}>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "paragraph":
            return (
              <Text key={i} style={[styles.text, { color }]} selectable>
                <Inlines inlines={b.inlines} />
              </Text>
            );
          case "heading":
            return (
              <Text key={i} style={[styles.text, styles.heading, { color }]} selectable>
                <Inlines inlines={b.inlines} />
              </Text>
            );
          case "list":
            return (
              <View key={i} style={styles.list}>
                {b.items.map((item, j) => (
                  <View key={j} style={styles.item}>
                    <Text style={[styles.text, styles.bullet]}>{b.ordered ? `${j + 1}.` : "•"}</Text>
                    <Text style={[styles.text, styles.itemText, { color }]} selectable>
                      <Inlines inlines={item} />
                    </Text>
                  </View>
                ))}
              </View>
            );
          case "code":
            return (
              <View key={i} style={styles.codeBlock}>
                <Text style={styles.code} selectable>
                  {b.text}
                </Text>
              </View>
            );
        }
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { gap: 8 },
  text: { fontSize: 16, lineHeight: 22 },
  heading: { fontWeight: "700", fontSize: 17 },
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  inlineCode: { fontFamily: "monospace", backgroundColor: colors.surfaceAlt, fontSize: 14 },
  list: { gap: 4 },
  item: { flexDirection: "row", gap: 8 },
  bullet: { color: colors.accent, minWidth: 16 },
  itemText: { flex: 1 },
  codeBlock: { backgroundColor: colors.bg, borderRadius: radius.sm, padding: 10 },
  code: { fontFamily: "monospace", fontSize: 13, color: colors.text },
});
