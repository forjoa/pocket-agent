import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import type { Conversation } from "../conversations";
import { colors, radius } from "../theme";

interface Props {
  visible: boolean;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onClose: () => void;
}

const when = (ts: number) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(ts);

export function ConversationList({ visible, conversations, activeId, onSelect, onDelete, onNew, onClose }: Props) {
  const confirmDelete = (c: Conversation) =>
    Alert.alert("Delete chat?", c.title, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => onDelete(c.id) },
    ]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close chats" />
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.title}>Chats</Text>
          <Pressable onPress={onNew} style={styles.newBtn} accessibilityLabel="New chat">
            <Text style={styles.newText}>＋ New</Text>
          </Pressable>
        </View>
        <FlatList
          data={conversations}
          keyExtractor={(c) => c.id}
          ListEmptyComponent={<Text style={styles.empty}>No chats yet.</Text>}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onSelect(item.id)}
              onLongPress={() => confirmDelete(item)}
              style={[styles.row, item.id === activeId && styles.active]}
              accessibilityHint="Long press to delete"
            >
              <Text style={styles.rowTitle} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={styles.rowMeta}>
                {item.messages.filter((m) => m.role === "user").length} messages · {when(item.updatedAt)}
              </Text>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: {
    maxHeight: "70%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 16,
    paddingBottom: 36,
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  title: { color: colors.text, fontSize: 20, fontWeight: "700" },
  newBtn: { backgroundColor: colors.accentSoft, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 6 },
  newText: { color: colors.accent, fontWeight: "600" },
  empty: { color: colors.muted, textAlign: "center", padding: 24 },
  row: { padding: 12, borderRadius: radius.sm, gap: 2 },
  active: { backgroundColor: colors.surfaceAlt },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: "600" },
  rowMeta: { color: colors.muted, fontSize: 12 },
});
