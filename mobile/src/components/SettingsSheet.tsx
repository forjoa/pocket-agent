import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { checkHealth } from "../api";
import { colors, radius } from "../theme";

interface Props {
  visible: boolean;
  serverUrl: string;
  onSave: (url: string) => void;
  onClose: () => void;
  onClear: () => void;
}

export function SettingsSheet({ visible, serverUrl, onSave, onClose, onClear }: Props) {
  const [url, setUrl] = useState(serverUrl);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setUrl(serverUrl);
      setStatus(null);
    }
  }, [visible, serverUrl]);

  const test = async () => {
    setStatus("Checking…");
    try {
      const h = await checkHealth(url);
      setStatus(`✓ ${h.model} · ${h.tools.length} tools`);
    } catch (e) {
      setStatus(`✗ ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <Text style={styles.title}>Settings</Text>
        <Text style={styles.label}>Server URL</Text>
        <TextInput
          style={styles.input}
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        {status && <Text style={styles.status}>{status}</Text>}
        <View style={styles.row}>
          <Pressable style={[styles.btn, styles.secondary]} onPress={test}>
            <Text style={styles.btnText}>Test</Text>
          </Pressable>
          <Pressable
            style={styles.btn}
            onPress={() => {
              onSave(url.trim());
              onClose();
            }}
          >
            <Text style={styles.btnText}>Save</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={() => {
            onClear();
            onClose();
          }}
        >
          <Text style={styles.danger}>Clear conversation</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 20,
    paddingBottom: 40,
    gap: 10,
  },
  title: { color: colors.text, fontSize: 20, fontWeight: "700", marginBottom: 6 },
  label: { color: colors.muted, fontSize: 13 },
  input: {
    color: colors.text,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    padding: 12,
    fontSize: 15,
    fontFamily: "monospace",
  },
  status: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: "row", gap: 10, marginTop: 6 },
  btn: { flex: 1, backgroundColor: colors.accent, borderRadius: radius.sm, padding: 12, alignItems: "center" },
  secondary: { backgroundColor: colors.surfaceAlt },
  btnText: { color: "#fff", fontWeight: "600" },
  danger: { color: colors.error, textAlign: "center", marginTop: 14 },
});
