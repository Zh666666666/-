import { evaluateSafetyCheckin, flagLabels, medicationLabels, painContexts, painLocations, type SafetyRecord } from "./clinical-safety";
import type { KoosJrRecord } from "./koos-jr";
import { evaluateRecoveryCurve } from "./recovery-curve";
import type { AiAnalysisItem, KneeDataPoint, PatientSummary } from "./rehab";
import { buildStageExercisePlan } from "./rehab-coach";

const missing = "暂无记录";
const bands = { PRE_OP: "术前", AHEAD: "高于参考带", ON_TRACK: "位于参考带", LAGGING: "恢复滞后", STIFFNESS_RISK: "关节僵硬风险" };
export const stageNames = { EARLY: "早期", INTERMEDIATE: "中期", ADVANCED: "进阶期" };

type Input = {
  patient: Pick<PatientSummary, "id" | "surgeryDate" | "targetFlexion">;
  records: readonly KneeDataPoint[];
  safetyCheckin?: SafetyRecord | null;
  koosJr?: readonly KoosJrRecord[];
  latestAnalysis?: AiAnalysisItem | null;
  now?: Date;
};

export function buildDataDrivenSoapDraft({ patient, records, safetyCheckin, koosJr = [], latestAnalysis, now = new Date() }: Input) {
  const valid = (row: { patientId: string; recordedAt: string }) =>
    row.patientId === patient.id && Date.parse(row.recordedAt) <= now.getTime();
  const newest = (a: { recordedAt: string }, b: { recordedAt: string }) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt);
  const measurements = records.filter(row => valid(row) && row.source !== "DEMO");
  const painRow = measurements.filter(row => row.source === "MANUAL" && Number.isFinite(row.painScore)).sort(newest)[0];
  const pain = painRow?.painScore;
  const stamp = (value: string) => new Date(value).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
  const [current, previous] = koosJr.filter(row => valid(row) && Number.isFinite(row.score)).sort(newest);
  const delta = previous ? +(current.score - previous.score).toFixed(1) : null;
  const screening = safetyCheckin && valid(safetyCheckin) ? safetyCheckin : null;
  const safety = screening?.payload;
  const result = safety && evaluateSafetyCheckin(safety);
  const subjective = [
    "手工疼痛评分：" + (pain == null ? missing : pain + "/10（" + stamp(painRow.recordedAt) + "）"),
    "快筛痛点与场景：" + (screening && safety ? painLocations[safety.painLocation] + " · " + painContexts[safety.painContext] + "（" + stamp(screening.recordedAt) + "）" : missing),
    "KOOS JR：" + (current ? current.score + " 分" : missing) + "，较上次变化：" +
      (delta == null ? missing : (delta > 0 ? "+" : "") + delta + " 分"),
  ].join("；");

  const curve = evaluateRecoveryCurve(patient.surgeryDate, measurements, now);
  const latest = curve.latest?.record;
  const analysis = latestAnalysis?.patientId === patient.id && Date.parse(latestAnalysis.createdAt) <= now.getTime()
    ? latestAnalysis.report.trim().split("\n")[0].slice(0, 240) : null;
  const objective = [
    !Number.isFinite(curve.postOpDay) ? "手术日期：" + missing : curve.postOpDay < 0 ? "术前" :
      `术后第 ${curve.postOpDay} 天（第 ${Math.max(1, curve.postOpWeek)} 周）`,
    (latest ? stamp(latest.recordedAt) + " " : "") + "屈曲：" + (latest ? latest.flexionAngle + "°" : missing) + "，伸直：" +
      (latest && Number.isFinite(latest.extensionAngle) ? latest.extensionAngle + "°" : missing),
    "恢复带：" + (curve.status ? bands[curve.status] : missing) + (curve.warning ?? (latest ? "，本次未触发僵硬风险提示" : "，僵硬风险：" + missing)),
    "快筛红旗：" + (result ? result.flags.map(flag => flagLabels[flag]).join("、") || "本次未触发" : missing),
    "抗凝药：" + (safety ? [safety.anticoagulantName, medicationLabels[safety.anticoagulantTaken]].filter(Boolean).join(" ") : missing),
    "AI 分析摘要：" + (analysis || missing),
  ].join("；");

  const limited = curve.status === "LAGGING" || curve.status === "STIFFNESS_RISK";
  const painful = (pain ?? 0) > 0 || (safety && safety.painLocation !== "NONE");
  const problems = [
    result?.flags.length && result.summary,
    current?.riskLevel === "HIGH" && "KOOS JR 高风险，需复核膝关节功能",
    safety?.anticoagulantTaken === "MISSED" && "抗凝药漏服待核实",
    limited && curve.status && bands[curve.status],
    painful && "需复核疼痛及其对训练的影响",
    delta != null && delta < 0 && "KOOS JR 较上次下降",
  ].filter(Boolean);
  const surgeryDay = new Date(patient.surgeryDate).getTime();
  const postOpPain = ((pain ?? 0) > 0 && Date.parse(painRow.recordedAt) >= surgeryDay)
    || (screening && screening.payload.painLocation !== "NONE" && Date.parse(screening.recordedAt) >= surgeryDay);
  const diagnosis = limited ? "关节活动受限" : postOpPain ? "术后疼痛" : "";
  let plan = "核对手术日期和训练目标，复核快筛、疼痛及活动度后制定训练计划。";
  if (result?.flags.length) plan = result.summary + " 暂停跟练，复核红旗处理结果。";
  else if (curve.warning) plan = curve.warning + " 复核后再调整训练。";
  else if (current?.riskLevel === "HIGH") plan = current.summary + " 复核后再调整训练。";
  else if (curve.postOpDay >= 0 && Number.isInteger(patient.targetFlexion) && patient.targetFlexion >= 31 && patient.targetFlexion <= 150) {
    const stage = buildStageExercisePlan(patient.surgeryDate, patient.targetFlexion, null, now);
    plan = stageNames[stage.stage] + "：先复核安全快筛、疼痛及活动度，确认医嘱后评估以下动作是否适用：" +
      stage.exercises.map(item => item.title).join("、") + "。随访复查屈伸及训练耐受情况。";
  }
  return { subjective, objective, assessment: problems.join("；") || "主要护理问题：暂无记录，待护士评估。", diagnosis, plan };
}
