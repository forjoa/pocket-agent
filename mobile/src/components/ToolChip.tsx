import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { ToolActivity } from "../chat";
import { colors, radius } from "../theme";

const LABELS: Record<string, string> = {
  calculator: "Calculator",
  current_time: "Clock",
  get_weather: "Weather",
  wikipedia_summary: "Wikipedia",
  get_device_location: "Your location",
  get_device_battery: "Battery",
};

const STATUS = { running: "running", ok: "done", error: "failed" } as const;

const preview = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v, null, 2);
  return s.length > 600 ? `${s.slice(0, 600)}…` : s;
};

export function ToolChip({ tool }: { tool: ToolActivity }) {
  const [open, setOpen] = useState(false);
  const dot = tool.status === "running" ? null : tool.status === "ok" ? colors.ok : colors.error;
  return (
    <Pressable
      onPress={() => setOpen((o) => !o)}
      style={styles.chip}
      accessibilityRole="button"
      accessibilityLabel={`${LABELS[tool.name] ?? tool.name} tool, ${STATUS[tool.status]}`}
      accessibilityHint={open ? "Hides the tool's input and output" : "Shows the tool's input and output"}
      accessibilityState={{ expanded: open, busy: tool.status === "running" }}
    >
      <View style={styles.row}>
        {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : <ActivityIndicator size="small" color={colors.accent} />}
        <Text style={styles.name}>{LABELS[tool.name] ?? tool.name}</Text>
        {tool.ms !== undefined && <Text style={styles.meta}>{tool.ms} ms</Text>}
        <Text style={styles.meta}>{open ? "▾" : "▸"}</Text>
      </View>
      {open && (
        <View style={styles.details}>
          <Text style={styles.label}>input</Text>
          <Text style={styles.code}>{preview(tool.input)}</Text>
          {tool.output !== undefined && (
            <>
              <Text style={styles.label}>output</Text>
              <Text style={styles.code}>{preview(tool.output)}</Text>
            </>
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: "flex-start",
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 6,
    maxWidth: "100%",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { color: colors.text, fontSize: 13, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: 12 },
  details: { marginTop: 8, gap: 4 },
  label: { color: colors.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6 },
  code: { color: colors.text, fontFamily: "monospace", fontSize: 12 },
});
