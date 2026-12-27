import type { KneeDataPoint } from "./rehab";

type Measurement = Pick<KneeDataPoint, "recordedAt" | "flexionAngle" | "extensionAngle"> & Partial<Pick<KneeDataPoint, "source">>;
type Status = "PRE_OP" | "AHEAD" | "ON_TRACK" | "LAGGING" | "STIFFNESS_RISK";
type Point = { day: number; band: [number, number] | null; flexion: number | null; recordedAt?: string };

// Day zero uses the first week's range. Interpolate missing weekly targets.
const bands: [number, number][] = [
  [60, 85], [60, 85], [85, 105], [90, 110], [95, 115], [100, 117.5],
  [105, 120], [107.5, 122.5], [110, 125], [110, 125], [110, 125], [110, 125], [110, 125],
];
const dayMs = 86400000;
// Use the same China calendar day in the browser and on UTC servers.
const calendarDay = (ms: number) => Math.floor((ms + 8 * 3600000) / dayMs);

function bandAt(day: number): [number, number] {
  const week = Math.min(day / 7, 12);
  const start = bands[Math.floor(week)];
  const end = bands[Math.ceil(week)];
  const mix = (i: number) => +(start[i] + (end[i] - start[i]) * (week % 1)).toFixed(1);
  return [mix(0), mix(1)];
}

export function evaluateRecoveryCurve(surgeryDate: string, records: readonly Measurement[], now = new Date()) {
  const surgery = calendarDay(Date.parse(surgeryDate));
  const postOpDay = calendarDay(now.getTime()) - surgery;
  const postOpWeek = Math.max(0, Math.ceil(postOpDay / 7));
  const samples = records.map(record => {
    const time = Date.parse(record.recordedAt);
    return { record, time, day: calendarDay(time) - surgery };
  }).filter(({ day, time, record }) => day >= 0 && time <= now.getTime() && Number.isFinite(record.flexionAngle))
    .sort((a, b) => a.time - b.time);
  const points: Point[] = bands.map((band, week) => ({ day: week * 7, band, flexion: null }));
  for (const { record, day } of samples) {
    points.push({ day, band: day <= 84 ? bandAt(day) : null, flexion: record.flexionAngle, recordedAt: record.recordedAt });
  }
  points.sort((a, b) => a.day - b.day);
  const latest = samples.at(-1);
  let status: Status | null = postOpDay < 0 ? "PRE_OP" : null;
  if (latest) {
    const { day, record: { flexionAngle, extensionAngle } } = latest;
    const [low, high] = bandAt(day);
    if (day >= 21 && (flexionAngle < 90 || extensionAngle > 10)) status = "STIFFNESS_RISK";
    else if (flexionAngle < low || extensionAngle > 5) status = "LAGGING";
    else status = flexionAngle > high ? "AHEAD" : "ON_TRACK";
  }
  const warning = status === "STIFFNESS_RISK"
    ? "关节僵硬（粘连）风险。" + (postOpDay <= 42 ? "目前仍在术后黄金 6 周干预期内，" : "") + "请尽快联系手术团队，由医护人员评估。"
    : null;
  return { postOpDay, postOpWeek, status, warning, points, latest, extensionTarget: [0, 5] as const };
}
