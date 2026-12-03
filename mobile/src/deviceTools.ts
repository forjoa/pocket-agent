import * as Battery from "expo-battery";
import * as Location from "expo-location";

/**
 * Tools the agent can run on this phone. The server owns their definitions and asks
 * for them mid-run; the app runs them here and sends the results back.
 */
export const DEVICE_TOOLS: Record<string, () => Promise<unknown>> = {
  async get_device_location() {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") throw new Error("The user did not grant location permission");
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const [place] = await Location.reverseGeocodeAsync(pos.coords).catch(() => []);
    // Rounded: city-level precision is enough for the agent and leaks less.
    return {
      latitude: Math.round(pos.coords.latitude * 100) / 100,
      longitude: Math.round(pos.coords.longitude * 100) / 100,
      city: place?.city ?? place?.subregion ?? null,
      country: place?.country ?? null,
    };
  },
  async get_device_battery() {
    const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
    return {
      level: level < 0 ? null : Math.round(level * 100),
      charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
    };
  },
};

export const SUPPORTED_DEVICE_TOOLS = Object.keys(DEVICE_TOOLS);

/** Runs one requested tool; failures become error results the model can explain. */
export async function runDeviceTool(name: string): Promise<{ ok: boolean; output: unknown; ms: number }> {
  const started = Date.now();
  const tool = DEVICE_TOOLS[name];
  try {
    if (!tool) throw new Error(`This app does not support ${name}`);
    return { ok: true, output: await tool(), ms: Date.now() - started };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err), ms: Date.now() - started };
  }
}
