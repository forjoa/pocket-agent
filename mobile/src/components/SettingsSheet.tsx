import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { checkHealth, type ServerConfig } from "../api";
import { colors, radius } from "../theme";

interface Props {
  visible: boolean;
  server: ServerConfig;
  onSave: (server: ServerConfig) => void;
  onClose: () => void;
  onClear: () => void;
}

export function SettingsSheet({ visible, server, onSave, onClose, onClear }: Props) {
  const [url, setUrl] = useState(server.url);
  const [token, setToken] = useState(server.token);
  const [modelKey, setModelKey] = useState(server.modelKey ?? "");
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setUrl(server.url);
      setToken(server.token);
      setModelKey(server.modelKey ?? "");
      setStatus(null);
    }
  }, [visible, server]);

  const test = async () => {
    setStatus("Checking…");
    try {
      const h = await checkHealth({ url, token, modelKey });
      const keyNote = h.byok ? (modelKey ? " · using your key" : " · needs your OpenRouter key below") : "";
      setStatus(`✓ ${h.model} · ${h.tools.length} tools${keyNote}`);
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
        <Text style={styles.label}>Access token (optional)</Text>
        <TextInput
          style={styles.input}
          value={token}
          onChangeText={setToken}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          placeholder="POCKET_AGENT_TOKEN"
          placeholderTextColor={colors.muted}
        />
        <Text style={styles.label}>OpenRouter key (optional)</Text>
        <TextInput
          style={styles.input}
          value={modelKey}
          onChangeText={setModelKey}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          placeholder="sk-or-v1-… (free at openrouter.ai/keys)"
          placeholderTextColor={colors.muted}
          accessibilityLabel="OpenRouter key"
        />
        <Text style={styles.hint}>Only needed when the server has no key of its own. Stored on this device and sent only to your server.</Text>
        {status && <Text style={styles.status}>{status}</Text>}
        <View style={styles.row}>
          <Pressable style={[styles.btn, styles.secondary]} onPress={test}>
            <Text style={styles.btnText}>Test</Text>
          </Pressable>
          <Pressable
            style={styles.btn}
            onPress={() => {
              onSave({ url: url.trim(), token: token.trim(), modelKey: modelKey.trim() });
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
          <Text style={styles.danger}>Delete this chat</Text>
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
  hint: { color: colors.muted, fontSize: 12, marginTop: -4 },
  row: { flexDirection: "row", gap: 10, marginTop: 6 },
  btn: { flex: 1, backgroundColor: colors.accent, borderRadius: radius.sm, padding: 12, alignItems: "center" },
  secondary: { backgroundColor: colors.surfaceAlt },
  btnText: { color: "#fff", fontWeight: "600" },
  danger: { color: colors.error, textAlign: "center", marginTop: 14 },
});
