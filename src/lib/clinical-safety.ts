import { z } from "zod";

const medication = z.enum(["TAKEN", "MISSED", "NOT_PRESCRIBED"]);
export const medicationLabels = { TAKEN: "已服", MISSED: "漏服", NOT_PRESCRIBED: "未开药" };
export const painLocations = { NONE: "无痛", ANTERIOR: "膝前", MEDIAL: "内侧", LATERAL: "外侧", POSTERIOR: "膝后", INCISION: "切口" };
export const painContexts = { REST: "休息时", NIGHT: "夜间", ACTIVITY: "活动时" };

const photo = z.string().max(350 * 1024).refine(url => {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!match || match[2].length % 4 !== 0) return false;
  const bytes = atob(match[2]);
  if (match[1] === "jpeg") return bytes.startsWith("\xff\xd8\xff") && bytes.endsWith("\xff\xd9");
  if (match[1] === "png") return bytes.startsWith("\x89PNG\r\n\x1a\n") && bytes.includes("IHDR") && bytes.includes("IEND");
  return bytes.startsWith("RIFF") && bytes.slice(8, 15) === "WEBPVP8";
});

export const safetyCheckinSchema = z.strictObject({
  peChestPainOrDyspnea: z.boolean(),
  dvtCalfSwelling: z.boolean(),
  dvtCalfTenderness: z.boolean(),
  dvtCalfWarmth: z.boolean(),
  woundRednessSpreading: z.boolean(),
  woundDrainageOrOdor: z.boolean(),
  woundDehiscence: z.boolean(),
  feverOver383: z.boolean(),
  temperatureC: z.number().min(30).max(45).nullable(),
  anticoagulantTaken: medication,
  anticoagulantName: z.string().trim().min(1).max(64).refine(name => [...name].every(c => c >= ' ')).nullable(),
  analgesicTaken: medication.optional(),
  painLocation: z.enum(["NONE", "ANTERIOR", "MEDIAL", "LATERAL", "POSTERIOR", "INCISION"]),
  painContext: z.enum(["REST", "NIGHT", "ACTIVITY"]),
  woundPhotoDataUrl: photo.nullable(),
});
export type SafetyCheckinPayload = z.infer<typeof safetyCheckinSchema>;

export const flagLabels = {
  PE_EMERGENCY: "PE 肺栓塞急症警示",
  DVT_RED_FLAG: "DVT 下肢血栓红旗",
  WOUND_RED_FLAG: "切口或发热红旗",
};

export function evaluateSafetyCheckin(p: SafetyCheckinPayload) {
  const flags: (keyof typeof flagLabels)[] = [];
  if (p.peChestPainOrDyspnea) flags.push("PE_EMERGENCY");
  if (p.dvtCalfSwelling || p.dvtCalfTenderness || p.dvtCalfWarmth) flags.push("DVT_RED_FLAG");
  if (p.woundRednessSpreading || p.woundDrainageOrOdor || p.woundDehiscence ||
      p.feverOver383 || (p.temperatureC ?? 0) >= 38.3) flags.push("WOUND_RED_FLAG");

  const missed = [p.anticoagulantTaken === "MISSED" && "抗凝药", p.analgesicTaken === "MISSED" && "止痛药"].filter(Boolean);
  const reminder = missed.length ? "漏服了" + missed.join("、") + "，请及时联系医生或药师，确认如何处理。" : "";
  const code = flags.at(0) ?? (missed.length ? "WATCH" : "LOW");
  const severity: "CRITICAL" | "HIGH" | "WATCH" | "LOW" = p.peChestPainOrDyspnea ? "CRITICAL" : flags.length ? "HIGH" : missed.length ? "WATCH" : "LOW";
  const riskLevel: "HIGH" | "MEDIUM" | "LOW" = flags.length ? "HIGH" : missed.length ? "MEDIUM" : "LOW";
  const summary = p.peChestPainOrDyspnea
    ? "胸痛或呼吸困难可能是急症，请立即拨打 120，不要等待护士回复。"
    : flags.length ? (flags.includes("DVT_RED_FLAG") ? "小腿出现异常，需排查血栓。" : "") +
      (flags.includes("WOUND_RED_FLAG") ? "切口异常或发热需要尽快检查。" : "") + "请立即就医。" + reminder
    : reminder || "这次没有发现快筛中的危险信号。若出现新的不适或症状加重，请及时就医。";
  return { code, flags, severity, riskLevel, summary } as const;
}

export type SafetyRecord = {
  id: string;
  patientId: string;
  kind: "SAFETY_CHECKIN";
  payload: SafetyCheckinPayload;
  recordedAt: string;
  createdAt: string;
  nurseReviewedAt: string | null;
  score: null;
  riskLevel: ReturnType<typeof evaluateSafetyCheckin>["riskLevel"];
  summary: string;
};
