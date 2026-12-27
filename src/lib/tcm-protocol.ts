import { z } from "zod";
import { evaluateSafetyCheckin, type SafetyCheckinPayload } from "./clinical-safety";

export const tcmNames = {
  ice_elevation: "冰敷抬高", acupoint_massage: "穴位轻揉", heat_fumigation: "热敷与中药熏洗",
  dietary_therapy: "食疗调养", emotional_care: "情志调养", daily_living: "起居防跌倒",
};
export const tcmStages = { ACUTE: "急性期", SUBACUTE: "亚急性期", RECOVERY: "恢复期" };
export const tcmStatuses = {
  PRIORITY: "优先推荐", RECOMMENDED: "适用", CAUTION: "谨慎", LOCKED_CONTRAINDICATED: "当前禁忌锁定",
};
export type TcmItem = keyof typeof tcmNames;
export const tcmItems = Object.keys(tcmNames) as TcmItem[];
export const tcmCheckinPayloadSchema = z.strictObject({
  itemId: z.enum(tcmItems),
  action: z.enum(["COMPLETED", "BOOKMARKED"]),
  durationMinutes: z.number().int().min(1).max(60).optional(),
  waterTempC: z.number().min(35).max(42).optional(),
  note: z.string().max(200).optional(),
}).refine(p => p.waterTempC === undefined || p.itemId === "heat_fumigation", "仅热敷可记录水温");
export type TcmPayload = z.infer<typeof tcmCheckinPayloadSchema>;

type Input = {
  surgeryDate: Date | string;
  latestSafetyCheckin?: SafetyCheckinPayload | { payload: SafetyCheckinPayload } | null;
  latestRecord?: { flexionAngle: number; extensionAngle: number; painScore: number | null } | null;
  pastMedicalHistory?: string | null;
  now?: Date | string;
};
const day = (date: Date | string) => Math.floor((new Date(date).getTime() + 8 * 3600000) / 86400000);

export function evaluateTcmProtocol({ surgeryDate, latestSafetyCheckin, latestRecord: r, pastMedicalHistory, now = new Date() }: Input) {
  const days = day(now) - day(surgeryDate);
  const postOpDay = Number.isFinite(days) && days >= 0 ? days : null;
  const stage = postOpDay === null ? null : days <= 14 ? "ACUTE" : days <= 42 ? "SUBACUTE" : "RECOVERY";
  const s = latestSafetyCheckin && "payload" in latestSafetyCheckin ? latestSafetyCheckin.payload : latestSafetyCheckin;
  const safety = s && evaluateSafetyCheckin(s);
  const red = !!safety?.flags.length;
  const alert = red || safety?.severity === "WATCH" ? safety?.summary : null;
  const reasons = [];
  if (!stage) reasons.push("请先核对手术日期");
  if (!s) reasons.push("尚无有效安全快筛，请先完成快筛");
  if (s?.peChestPainOrDyspnea) reasons.push("胸痛或呼吸困难，请立即拨打 120");
  if (safety?.flags.includes("DVT_RED_FLAG")) reasons.push("小腿异常，需立即就医排查血栓");
  if (s?.woundRednessSpreading || s?.woundDrainageOrOdor || s?.woundDehiscence) reasons.push("切口红肿、渗液或裂开，请立即就医");
  const massageLock = reasons.join("；");
  if (s?.feverOver383 || (s?.temperatureC ?? 0) >= 38.3) reasons.push("发热，请立即就医");
  if (stage === "ACUTE") reasons.push("术后第 0–14 天禁止热敷和熏洗");
  const warning = s && s.anticoagulantTaken !== "NOT_PRESCRIBED"
    ? "三七、当归、川芎等活血药食与抗凝药联用可能增加出血风险。食疗或熏洗前必须先经医生或药师核对。"
    : null;
  const chronic = /糖尿病|高血压|肾病|肾功能/.test(pastMedicalHistory ?? "");
  const pain = (r?.painScore ?? 0) >= 6;
  const movement = !r ? "还没有训练记录，请按医护指导活动。" : pain
    ? `最近疼痛 ${r.painScore}/10 分，别忍痛训练，请联系医护。`
    : r.extensionAngle > 5 ? `伸膝角度 ${r.extensionAngle}°，伸不直时别用力下压。`
    : `最近屈膝 ${r.flexionAngle}°，弯到发紧就停，别硬掰。`;
  function item(status: keyof typeof tcmStatuses, tip: string, lock = "", herbDrugWarning: string | null = null) {
    return {
      status: lock ? "LOCKED_CONTRAINDICATED" as const : red ? "CAUTION" as const : status,
      lockReason: lock || null, personalizedTip: red ? safety!.summary : tip, herbDrugWarning,
    };
  }
  const modules = {
    ice_elevation: item(stage === "ACUTE" || pain ? "PRIORITY" : "RECOMMENDED",
      movement + "按医嘱抬高患腿，冰袋隔毛巾，皮肤麻木就取下。"),
    acupoint_massage: item(stage === "RECOVERY" && !pain && !warning ? "RECOMMENDED" : "CAUTION",
      movement + "请医护示范穴位和力度，避开切口与肿痛处。", massageLock),
    heat_fumigation: item("CAUTION", movement + "先确认切口完全愈合、医护同意，再考虑热敷。不要自行配药熏洗。", reasons.join("；"), warning),
    dietary_therapy: item(chronic || warning || !s ? "CAUTION" : "RECOMMENDED",
      (chronic ? "结合既往病史，请先和医护核对饮食限制。" : "三餐规律，搭配蛋、奶或豆制品。") + "不要自行加药材进补。", "", warning),
    emotional_care: item(pain ? "PRIORITY" : "RECOMMENDED",
      r?.painScore != null ? `上次疼痛 ${r.painScore}/10 分，和家人说说哪里不舒服，别勉强追角度。` : "让家人陪你慢慢呼吸，记下一件今天做得到的小事。"),
    daily_living: item(stage !== "RECOVERY" || pain || (r?.extensionAngle ?? 0) > 5 ? "PRIORITY" : "RECOMMENDED",
      movement + "起身先坐稳，用好助行器，夜间留灯，走道不要放杂物。"),
  };
  return { postOpDay, stage, alert, modules, movement } as const;
}
