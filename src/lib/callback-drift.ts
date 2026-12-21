import type { SensorSampleItem } from "./rehab";

type Tick = { at: number; seq: number };

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

// Compare callback cadence, not device clocks. Sequence gaps can be upload losses.
// Unknown rates, discontinuities and sparse windows provide no drift evidence.
function offsets(stream: Tick[], start: number, binMs: number) {
  const first = stream[0], last = stream.at(-1);
  if (!last || last.at - first.at < binMs * 3.75 || last.seq <= first.seq) return null;
  const step = (last.at - first.at) / (last.seq - first.seq);
  const period = [100, 50, 20].find(ms => Math.abs(step / ms - 1) < 0.03);
  if (!period) return null;
  const bins: number[][] = [[], [], [], []];
  for (let i = 0; i < stream.length; i++) {
    const { at, seq } = stream[i];
    if (i && (seq <= stream[i - 1].seq || at - stream[i - 1].at > 250)) return null;
    bins[Math.floor((at - start) / binMs)].push(at - first.at - (seq - first.seq) * period);
  }
  return bins.some(bin => bin.length < binMs * 0.75 / period) ? null : bins.map(median);
}

export function callbackDrift(ordered: SensorSampleItem[]) {
  const streams: Tick[][] = [[], []];
  for (const sample of ordered) {
    const seq = sample.captureSequence;
    if (sample.angleVersion !== "pitch-difference-v1" || sample.source !== "HARDWARE"
      || seq == null || !Number.isSafeInteger(seq)) continue;
    const side = sample.placement === "THIGH" ? 0 : sample.placement === "SHANK" ? 1 : -1;
    const at = Date.parse(sample.recordedAt);
    if (side >= 0 && Number.isFinite(at)) streams[side].push({ at, seq });
  }
  if (streams.some(stream => !stream.length)) return false;
  // Keep the same minimum accumulated shift for fast and slow changes.
  return [2000, 1000, 4000, 8000].some(binMs => drifting(streams, binMs));
}

function drifting([upper, lower]: Tick[][], binMs: number) {
  const span = binMs * 4;
  const last = Math.min(upper.at(-1)!.at, lower.at(-1)!.at);
  let next = Math.max(upper[0].at, lower[0].at);
  let j = 0;
  // Anchor windows to observed ticks so a long offline gap costs no extra iterations.
  for (let i = 0; i < upper.length; i++) {
    const start = upper[i].at;
    if (start < next) continue;
    if (last - start < binMs * 3.75) break;
    next = start + binMs;
    while (j < lower.length && lower[j].at < start) j++;
    if (j === lower.length) break;
    const windows = [upper, lower].map((stream, side) => {
      const begin = side ? j : i;
      let end = begin;
      while (end < stream.length && stream[end].at < start + span) end++;
      return offsets(stream.slice(begin, end), start, binMs);
    });
    const [a, b] = windows;
    if (!a || !b) continue;
    const diff = a.map((value, k) => value - b[k]);
    const shift = diff[3] - diff[0];
    if (Math.abs(shift) >= 36 && diff.slice(1).every((v, k) => (v - diff[k]) * Math.sign(shift) >= 4)) return true;
  }
  return false;
}
