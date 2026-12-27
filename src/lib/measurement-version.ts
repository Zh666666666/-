import type { SensorSampleItem } from "./rehab";

type Frame = Pick<SensorSampleItem, "placement" | "angleVersion" | "zeroKey">;
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function zeroKey(generation: unknown, offsets: unknown) {
  const { roll, pitch, yaw } = object(offsets);
  if (typeof generation !== "string" || !/^(raw|legacy|[a-f0-9-]{36})$/.test(generation)
    || ![roll, pitch, yaw].every(v => typeof v === "number" && Math.abs(v) <= 180)) return "invalid";
  return JSON.stringify([generation, roll, pitch, yaw]);
}

export function measurementVersion(value: unknown) {
  const raw = object(value);
  if (raw.angleVersion === undefined && raw.zeroGeneration === undefined) return {};
  return {
    angleVersion: raw.angleVersion === "pitch-difference-v1" || raw.angleVersion === "gravity-tilt-v2" ? raw.angleVersion : "unsupported",
    zeroKey: zeroKey(raw.zeroGeneration, raw.softwareZero),
  };
}

// Each device can be zeroed independently. Compare within a placement, not across legs.
export function measurementIssue(samples: Frame[], baseline?: unknown) {
  const record = object(baseline);
  const keys = new Map<string, string | undefined>();
  let version: string | undefined;
  for (const sample of samples) {
    if (sample.placement !== "THIGH" && sample.placement !== "SHANK") continue;
    if ((sample.angleVersion !== undefined && sample.angleVersion !== "pitch-difference-v1" && sample.angleVersion !== "gravity-tilt-v2")
      || (keys.size && version !== sample.angleVersion)) return "ANGLE_VERSION_CHANGED";
    version = sample.angleVersion;
    if (sample.zeroKey === "invalid" || (keys.has(sample.placement) && keys.get(sample.placement) !== sample.zeroKey)) {
      return "ZERO_CHANGED";
    }
    keys.set(sample.placement, sample.zeroKey);
  }
  if (keys.size && baseline !== undefined && (version || record.angleVersion !== undefined)) {
    if (version !== record.angleVersion) return "BASELINE_CHANGED";
    for (const [placement, key] of keys) {
      const side = object(record[placement.toLowerCase()]);
      if (side.zeroGeneration === "raw" || key !== zeroKey(side.zeroGeneration, side.offset)) return "BASELINE_CHANGED";
    }
  }
  return null;
}
