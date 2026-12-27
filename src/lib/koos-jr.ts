import { z } from "zod";

export const koosJrQuestions = [
  "早晨刚睡醒时，膝盖有多僵硬？",
  "转身或扭动膝盖时，有多痛？",
  "把膝盖完全伸直时，有多痛？",
  "上楼或下楼时，膝盖有多痛？",
  "站着时，膝盖有多痛？",
  "从椅子上站起来，有多困难？",
  "弯腰捡起地上的东西，有多困难？",
] as const;
export const koosJrChoices = ["无", "轻度", "中度", "重度", "极重度"] as const;

// HSS KOOS, JR. v1.0 Rasch interval scores, indexed by summed response.
const interval = [
  100.000, 91.975, 84.600, 79.914, 76.332, 73.342, 70.704, 68.284, 65.994, 63.776,
  61.583, 59.381, 57.140, 54.840, 52.465, 50.012, 47.487, 44.905, 42.281, 39.625,
  36.931, 34.174, 31.307, 28.251, 24.875, 20.941, 15.939, 8.291, 0.000,
];

export const koosJrPayloadSchema = z.strictObject({
  answers: z.array(z.number().int().min(0).max(4)).length(koosJrQuestions.length),
  milestoneTag: z.enum(["PRE_OP", "WEEK_2", "WEEK_6", "MONTH_3", "ROUTINE"]).optional(),
});
export type KoosJrPayload = z.infer<typeof koosJrPayloadSchema>;

export function evaluateKoosJr(payload: KoosJrPayload, previousScore?: number | null) {
  const rawTotal = koosJrPayloadSchema.parse(payload).answers.reduce((sum, n) => sum + n, 0);
  const intervalScore = Math.round(interval[rawTotal] * 10) / 10;
  const riskLevel = intervalScore >= 70 ? "LOW" : intervalScore >= 50 ? "MEDIUM" : "HIGH";
  const delta = previousScore == null ? null : (Math.round(intervalScore * 10) - Math.round(previousScore * 10)) / 10;
  const summary = riskLevel === "LOW" ? "膝盖功能较好，请按医嘱继续康复。"
    : riskLevel === "MEDIUM" ? "膝盖还有些不舒服或活动不便，复诊时请告诉医护人员。"
    : "膝盖不适或活动受限较明显，请尽快联系医护人员评估。";
  return { rawTotal, intervalScore, riskLevel, summary, delta } as const;
}

export type KoosJrRecord = {
  id: string;
  patientId: string;
  kind: "KOOS_JR";
  payload: KoosJrPayload;
  recordedAt: string;
  createdAt: string;
  nurseReviewedAt: string | null;
  score: number;
  riskLevel: ReturnType<typeof evaluateKoosJr>["riskLevel"];
  summary: string;
};
