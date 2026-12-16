import type { SensorSampleItem } from "./rehab";

type Tick = { at: number; seq: number };
const span = 8000;

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

// Compare callback cadence, not device clocks. Sequence gaps can be upload losses.
// Unknown rates, discontinuities and sparse windows provide no drift evidence.
function offsets(stream: Tick[], start: number) {
  const first = stream[0], last = stream.at(-1);
  if (!last || last.at - first.at < span - 500 || last.seq <= first.seq) return null;
  const step = (last.at - first.at) / (last.seq - first.seq);
  const period = [100, 50, 20].find(ms => Math.abs(step / ms - 1) < 0.03);
  if (!period) return null;
  const bins: number[][] = [[], [], [], []];
  for (let i = 0; i < stream.length; i++) {
    const { at, seq } = stream[i];
    if (i && (seq <= stream[i - 1].seq || at - stream[i - 1].at > 250)) return null;
    bins[Math.floor((at - start) / 2000)].push(at - first.at - (seq - first.seq) * period);
  }
  return bins.some(bin => bin.length < 1500 / period) ? null : bins.map(median);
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
  const [upper, lower] = streams;
  if (!upper.length || !lower.length) return false;
  let next = Math.max(upper[0].at, lower[0].at);
  let j = 0;
  // Anchor windows to observed ticks so a long offline gap costs no extra iterations.
  for (let i = 0; i < upper.length; i++) {
    const start = upper[i].at;
    if (start < next) continue;
    next = start + 2000;
    while (j < lower.length && lower[j].at < start) j++;
    if (j === lower.length) break;
    const windows = streams.map((stream, side) => {
      const begin = side ? j : i;
      let end = begin;
      while (end < stream.length && stream[end].at < start + span) end++;
      return offsets(stream.slice(begin, end), start);
    });
    const [a, b] = windows;
    if (!a || !b) continue;
    const diff = a.map((value, k) => value - b[k]);
    const shift = diff[3] - diff[0];
    if (Math.abs(shift) >= 36 && diff.slice(1).every((v, k) => (v - diff[k]) * Math.sign(shift) >= 4)) return true;
  }
  return false;
}
