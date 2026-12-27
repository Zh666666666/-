import { z } from "zod";

const stages = z.enum(["EARLY", "INTERMEDIATE", "ADVANCED"]);
const ids = z.enum(["ankle", "quad", "slide", "seated", "extension", "raise", "chair", "squat", "step"]);
const angle = z.number().int().min(31).max(150);
const dailyExercise = z.strictObject({
  id: ids,
  targetReps: z.number().int().min(1).max(50).optional(),
  holdSeconds: z.number().int().min(3).max(5).optional(),
  targetAngleDeg: angle.optional(),
});

export const rehabPrescriptionPayloadSchema = z.strictObject({
  customTargetFlexion: angle.optional(),
  stageOverride: stages.optional(),
  dailyExercises: z.array(dailyExercise).min(1).max(9)
    .refine(items => new Set(items.map(item => item.id)).size === items.length).optional(),
  stopPainThreshold: z.number().int().min(1).max(7).optional(),
  note: z.string().trim().max(500).optional(),
}).refine(value => Object.values(value).some(Boolean));

export type RehabPrescription = z.infer<typeof rehabPrescriptionPayloadSchema>;
export type CoachExercise = {
  id: z.infer<typeof ids>;
  title: string;
  stage: z.infer<typeof stages>;
  sensorGuided: boolean;
  targetAngleDeg: number;
  holdSeconds: number;
  targetReps: number;
  elderCue: string;
  mistakeWarning: string;
  stopRule: string;
  illustrationKey: z.infer<typeof ids>;
};

function movement(stage: CoachExercise["stage"], id: CoachExercise["id"], title: string,
  elderCue: string, mistakeWarning: string, sensorGuided = false) {
  return { stage, id, title, elderCue, mistakeWarning, sensorGuided, illustrationKey: id };
}

export const catalog = [
  movement("EARLY", "ankle", "踝泵防血栓", "腿放松，脚尖慢慢勾起，再往下踩。", "别带着整条腿晃。"),
  movement("EARLY", "quad", "股四头肌压平伸直", "大腿绷紧，膝窝轻轻往床上贴。", "别用手硬压膝盖。"),
  movement("EARLY", "slide", "床上轻柔足跟滑动", "躺好，脚跟贴床慢慢往回收，再滑出去。", "别翘臀，膝盖别往里倒。", true),
  movement("INTERMEDIATE", "seated", "坐位屈膝牵伸", "坐稳，脚跟向椅子底下收，再慢慢伸腿。", "别猛拉，也别离开椅面。", true),
  movement("INTERMEDIATE", "extension", "脚跟垫卷压直", "脚跟垫上毛巾卷，放松，让腿慢慢伸直。", "垫在脚跟，别垫膝窝。"),
  movement("INTERMEDIATE", "raise", "仰卧直腿抬高", "躺好，绷直腿，慢慢抬起再落下。", "膝盖打弯就先停。"),
  movement("ADVANCED", "chair", "深屈牵伸坐椅起坐", "扶稳椅子，慢慢坐下，坐稳再起身。", "别坐矮凳，别突然下落。", true),
  movement("ADVANCED", "squat", "扶椅微蹲", "双手扶牢椅背，屁股往后坐一点，再站直。", "别深蹲，膝盖别往里扣。"),
  movement("ADVANCED", "step", "扶手上下台阶", "有人陪，扶紧栏杆，上楼好腿先，下楼患腿先。", "别抢节拍，站稳再迈步。"),
];

// Compare civil dates in China, independent of the server's timezone.
function day(value: Date | string) {
  return Math.floor((new Date(value).getTime() + 8 * 3600000) / 86400000);
}

export function buildStageExercisePlan(surgeryDate: Date | string, targetFlexion: number,
  prescription?: RehabPrescription | null, now: Date | string = new Date()) {
  const days = day(now) - day(surgeryDate);
  if (!Number.isFinite(days) || days < 0) throw new Error("请核对手术日期");
  const stage = prescription?.stageOverride ?? (days <= 14 ? "EARLY" : days <= 42 ? "INTERMEDIATE" : "ADVANCED");
  const target = angle.parse(prescription?.customTargetFlexion ?? targetFlexion);
  const stopPainThreshold = prescription?.stopPainThreshold ?? 7;
  const list: z.infer<typeof dailyExercise>[] = prescription?.dailyExercises ??
    catalog.filter(item => item.stage === stage).map(({ id }) => ({ id }));
  const exercises: CoachExercise[] = list.map(config => {
    const item = catalog.find(entry => entry.id === config.id)!;
    return {
      ...item, stage,
      targetAngleDeg: item.sensorGuided ? config.targetAngleDeg ?? target : 0,
      holdSeconds: config.holdSeconds ?? (stage === "EARLY" ? 3 : 5),
      targetReps: config.targetReps ?? 5,
      stopRule: `疼痛达到 ${stopPainThreshold} 分、疼痛加重或感到不适，请停练并联系护士。`,
    };
  });
  return { days, stage, targetFlexion: target, stopPainThreshold, exercises, note: prescription?.note };
}

export type CoachState = {
  phase: "READY" | "BENDING" | "HOLDING" | "RETURNING";
  reps: number;
  holdStartMs: number | null;
  remaining: number;
  cue: string;
};
export const initialCoachState: CoachState = { phase: "READY", reps: 0, holdStartMs: null, remaining: 0, cue: "" };

export function advanceCoachRep(state: CoachState, angleDeg: number, nowMs: number,
  exercise: Pick<CoachExercise, "targetAngleDeg" | "targetReps" | "holdSeconds">): CoachState {
  const next = { ...state, cue: "" };
  if (state.reps >= exercise.targetReps) return next;
  if (!Number.isFinite(angleDeg) || angleDeg < 0 || angleDeg > 180 || !Number.isFinite(nowMs))
    return { ...initialCoachState, reps: state.reps };
  if (state.phase === "RETURNING") {
    if (angleDeg > 25) return next;
    const reps = state.reps + 1;
    return { ...initialCoachState, reps, cue: `很好，已完成第${reps}次` };
  }
  if (angleDeg < exercise.targetAngleDeg - 5) {
    if (state.phase === "READY" && angleDeg <= 25) return next;
    return { ...initialCoachState, reps: state.reps, phase: "BENDING",
      cue: state.phase === "HOLDING" ? "放松，重新来" : state.phase === "READY" ? "慢慢弯腿" : "" };
  }
  if (state.holdStartMs === null || nowMs < state.holdStartMs) {
    return { ...next, phase: "HOLDING", holdStartMs: nowMs, remaining: exercise.holdSeconds,
      cue: `到了目标角度，稳住别动，慢慢数${exercise.holdSeconds}秒` };
  }
  const remaining = exercise.holdSeconds - Math.floor((nowMs - state.holdStartMs) / 1000);
  if (remaining <= 0) return { ...next, phase: "RETURNING", holdStartMs: null, remaining: 0, cue: "很好，慢慢放平" };
  return { ...next, remaining, cue: remaining !== state.remaining ? String(remaining) : "" };
}
