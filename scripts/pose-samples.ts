import { epoch, motion } from "./synthetic-motion";
import { measurementVersion } from "../src/lib/measurement-version";
import type { SensorSampleItem } from "../src/lib/rehab";

// Independent clocks, no network. Both sensors start at -40 degrees, away from the pitch fold.
const angleVersion = "pitch-difference-v1";
const side = { zeroGeneration: "legacy", offset: { roll: 0, pitch: -40, yaw: 0 } };
export const baseline = { angleVersion, thigh: side, shank: side };
const version = measurementVersion({ angleVersion, zeroGeneration: "legacy", softwareZero: side.offset });
const templates = motion().slice(0, 2);
export const modes = ["bend", "common", "yaw-drift", "axial-slip", "time-drift", "upper-drift", "jitter-loss", "shared-delay", "fixed-delay"] as const;
export type Mode = typeof modes[number];

export function poseSamples(upper: number, lower: number, phase: number, noise: number, mode: Mode, lagMs = 100, seconds = 16) {
  const samples: SensorSampleItem[] = [];
  for (const [index, hz] of [upper, lower].entries()) {
    for (let n = 0; n <= seconds * hz; n++) {
      const t = n / hz + (index ? phase / 1000 : 0);
      const variable = (index && mode === "time-drift") || (!index && mode === "upper-drift");
      const jitter = 0.004 * (1 + Math.sin(n * 17 + index));
      const drift = variable ? t * 0.01 + (mode === "upper-drift" && noise ? jitter : 0)
        : mode === "jitter-loss" ? jitter
        : mode === "shared-delay" ? t * 0.01
        : mode === "fixed-delay" ? Math.max(0, index ? lagMs : -lagMs) / 1000 : 0;
      const common = 25 * Math.sin(t * 4);
      const bend = mode === "common" ? 0 : 95 * (1 - Math.cos(Math.PI * t / 2)) / 2;
      const id = index + ":" + n;
      samples.push({
        ...templates[index], ...version, id, gatewaySampleId: id, captureSequence: n + 1,
        recordedAt: new Date(epoch + Math.round((t + drift) * 1000)).toISOString(),
        pitch: common + index * (bend + (mode === "axial-slip" ? t : 0)) + noise * Math.sin(n * 17 + index),
        yaw: index && mode === "yaw-drift" ? t * 2 : 0,
        gy: 100 * Math.cos(t * 4) + (index && bend ? 95 * Math.PI / 4 * Math.sin(Math.PI * t / 2) : 0),
      });
    }
  }
  samples.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  return samples;
}
