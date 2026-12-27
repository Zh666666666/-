type Pose = { roll: number | null; pitch: number | null };
type Pair = { at: number; thigh: Pose; shank: Pose; flexionAngle: number };
type Point = { t: number; angle: number };
const round = (x: number) => Math.round(x * 10) / 10;
const mean = (xs: number[]) => xs.reduce((sum, n) => sum + n, 0) / xs.length;

function bounds(values: number[]) {
  values.sort((a, b) => a - b);
  function percentile(p: number) {
    const i = (values.length - 1) * p;
    const j = Math.floor(i);
    return values[j] + (values[Math.ceil(i)] - values[j]) * (i - j);
  }
  return [percentile(.05), percentile(.95)];
}

function milestone(angle: number) {
  if (angle < 65) return { code: "EARLY_PROTECTION", label: "早期保护", everydayMeaning: "可对照床上轻轻屈伸的动作，起身时请人协助。" } as const;
  if (angle < 90) return { code: "LEVEL_WALKING", label: "平地行走", everydayMeaning: "弯曲幅度可对照平地迈步，走得稳还要看腿力和平衡。" } as const;
  if (angle < 110) return { code: "STAIRS_AND_CHAIR", label: "台阶与起坐", everydayMeaning: "幅度可对照从椅子起身或迈台阶，是否需要扶手请让治疗师评估。" } as const;
  return { code: "FULL_DAILY_FUNCTION", label: "多数日常活动", everydayMeaning: "幅度可对照穿袜、坐下和起身等动作，能否独立完成还要看疼痛和腿力。" } as const;
}

// Count a sustained backtrack once. Use time-weighted speed variation so
// short callback bursts do not dominate the whole movement.
function phase(points: Point[], from: number, to: number, direction: number) {
  const duration = points[to].t - points[from].t;
  const speed = Math.abs(points[to].angle - points[from].angle) / duration;
  let reversals = 0, variation = 0, fastSeconds = 0;
  let extreme = direction * points[from].angle;
  let reversing = false;
  for (let i = from + 1; i <= to; i++) {
    const dt = points[i].t - points[i - 1].t;
    const v = direction * (points[i].angle - points[i - 1].angle) / dt;
    variation += Math.abs(v - speed) * dt;
    if (Math.abs(v) > 120 + 1e-8) fastSeconds += dt;
    const x = direction * points[i].angle;
    if (reversing ? x - extreme > 1.5 : extreme - x > 1.5) {
      reversing = !reversing;
      if (reversing) reversals++;
      extreme = x;
    } else extreme = reversing ? Math.min(extreme, x) : Math.max(extreme, x);
  }
  return { speed: round(speed), reversals, fastSeconds, duration, variation: variation / (duration * Math.max(1, speed)) };
}

function measure(points: Point[], start: number, peak: number, end: number, index: number) {
  const top = points[peak].angle;
  let left = peak, right = peak;
  while (left > start && points[left - 1].angle >= top - 5) left--;
  while (right < end && points[right + 1].angle >= top - 5) right++;
  const up = phase(points, start, left, 1);
  const down = phase(points, right, end, -1);
  return {
    cycle: {
      index, startSeconds: points[start].t, peakSeconds: points[peak].t, endSeconds: points[end].t,
      peakAngleDeg: round(top), endExtensionDeg: round(points[end].angle),
      peakHoldSeconds: round(points[right].t - points[left].t),
      avgFlexionSpeedDps: up.speed, avgExtensionSpeedDps: down.speed,
      velocityReversals: up.reversals + down.reversals,
    },
    variation: (up.variation + down.variation) / 2,
    fastFraction: (up.fastSeconds + down.fastSeconds) / (up.duration + down.duration),
  };
}

function progression(peaks: number[]) {
  if (peaks.length < 3) return "INSUFFICIENT" as const;
  const n = Math.floor(peaks.length / 2);
  const delta = mean(peaks.slice(-n)) - mean(peaks.slice(0, n));
  return delta >= 5 ? "IMPROVING" as const : delta <= -5 ? "FATIGUING" as const : "STEADY" as const;
}

// Inputs are ordered, filtered pairs. Segment boundaries come from the same
// gap, placement and device checks as the original repetition counter.
export function calculateMovementQuality(pairs: readonly Pair[], unsignedRom?: number, breaks = new Set<number>()) {
  if (pairs.length < 2 || pairs.some(p => !Number.isFinite(p.thigh.pitch) || !Number.isFinite(p.shank.pitch)
    || !Number.isFinite(p.at) || !Number.isFinite(p.flexionAngle))) return null;
  const signedDeltaPitch = pairs.map(p => ((p.shank.pitch! - p.thigh.pitch!) % 360 + 540) % 360 - 180);
  const sorted = [...signedDeltaPitch];
  const [low, high] = bounds(sorted);
  const [floor, ceiling] = bounds(pairs.map(p => p.flexionAngle));
  const span = high - low;
  const suspect = sorted[0] <= -12 && sorted[sorted.length - 1] >= 12 && span - (unsignedRom ?? ceiling - floor) >= 12;
  const forward = Math.abs(low) <= Math.abs(high);
  const zero = forward ? low : high;
  const points = signedDeltaPitch.map((x, i) => ({
    t: (pairs[i].at - pairs[0].at) / 1000,
    angle: Math.max(0, forward ? x - zero : zero - x),
  }));
  const measured: ReturnType<typeof measure>[] = [];
  let start = -1, peak = -1, end = -1, nextStart = -1;
  function finish() {
    if (end >= 0) measured.push(measure(points, start, peak, end, measured.length + 1));
    start = nextStart;
    peak = end = nextStart = -1;
  }
  for (const [i, p] of points.entries()) {
    if (breaks.has(i) || (i && (p.t <= points[i - 1].t || p.t - points[i - 1].t > 2))) {
      finish();
      start = -1;
    }
    if (end >= 0 && p.angle > 25) finish();
    if (p.angle <= 25) {
      if (peak >= 0) {
        // A rest at full extension belongs to neither movement phase.
        if (end < 0 || p.angle < points[end].angle) end = i;
        if (p.angle === points[end].angle) nextStart = i;
      } else if (start < 0 || p.angle <= points[start].angle) start = i;
    } else if (start >= 0 && p.angle >= 35 && (peak < 0 || p.angle > points[peak].angle)) peak = i;
  }
  finish();
  const cycles = measured.map(m => m.cycle);
  const average = (key: keyof typeof cycles[number]) => cycles.length ? round(mean(cycles.map(c => c[key]))) : null;
  const excessiveSpeed = measured.some(m => m.fastFraction > 0);
  // Descriptive heuristic, not a validated clinical scale.
  const penalty = measured.map(m => 12 * m.variation + 8 * m.cycle.velocityReversals + 40 * m.fastFraction);
  return {
    signedRomDeg: round(span), zeroOffsetSuspect: suspect, zeroOffsetEstimatedDeg: suspect ? round(Math.abs(zero)) : null,
    cycles, meanPeakHoldSeconds: average("peakHoldSeconds"), meanFlexionSpeedDps: average("avgFlexionSpeedDps"),
    meanExtensionSpeedDps: average("avgExtensionSpeedDps"), excessiveSpeed,
    smoothnessScore: cycles.length ? Math.max(0, Math.round(100 - mean(penalty))) : null,
    progressionTrend: progression(cycles.map(c => c.peakAngleDeg)),
    functionalMilestone: milestone(round(suspect ? span : ceiling)),
  };
}

export type MovementQuality = NonNullable<ReturnType<typeof calculateMovementQuality>>;
