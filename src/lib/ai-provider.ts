import { z } from "zod";
import type { buildAiProviderEvidence } from "./ai-evidence";

type Evidence = ReturnType<typeof buildAiProviderEvidence> & { reconstructionNote?: string };
type Environment = Record<string, string | undefined>;

const freeModels = [
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "z-ai/glm-5.3:free",
  "google/gemma-4-26b-a4b-it:free",
  "openrouter/free",
];

const resultSchema = z.object({
  report: z.string().trim().min(1),
  recommendation: z.string().trim().min(1),
}).strict();

const value = (n: number | null, unit = "°") => n == null ? "证据不足" : n + unit;

export function buildDeterministicClinicalAnalysis(evidence: Evidence) {
  const { rom, training, trend, risk, warnings, dataQuality: q } = evidence.metrics;
  const target = evidence.patientContext.targetFlexion;
  const ready = q.measurementStatus === "READY" && q.calibrationStatus === "GOOD";
  const calibration = { GOOD: "良好", MISSING: "缺少记录", MISMATCHED: "设备不匹配", NOT_GOOD: "未达标" };
  const levels = { INSUFFICIENT_DATA: "证据不足", STABLE: "稳定", WATCH: "需关注", HIGH: "优先复核" };
  const gap = rom.peakFlexion == null ? null : Math.round((target - rom.peakFlexion) * 10) / 10;
  const comparison = gap == null ? "无法比较" : gap > 0 ? `距目标差 ${gap}°` : "达到参考角度";
  const report = [
    ready ? "【质量门】通过，供康复监测复核。" : `【质量门】未通过，仅供技术复核（${q.reasonCodes.join("、") || q.measurementStatus}）。`,
    evidence.reconstructionNote,
    `【活动度】ROM ${value(rom.value)}，P95 峰值屈曲 ${value(rom.peakFlexion)}，目标 ${target}°，${comparison}，完成度 ${value(rom.targetCompletionPercent, "%")}。P05 ${value(rom.minimumFlexion)}，伸直缺失 ${value(rom.extensionDeficit)}。`,
    `【训练量】完整屈伸 ${value(training.repetitions, " 次")}，有效活动 ${value(training.activeDurationSeconds, " 秒")}，频率 ${value(training.cadencePerMinute, " 次/分")}。`,
    `【数据质量】${q.score}/100，校准${calibration[q.calibrationStatus]}，同步 ${q.synchronizedPairs} 对，配对时差 P95 ${value(q.pairGapP95Ms, " ms")}。质量评分不代表测角准确度。`,
    `【手工记录趋势】近期均值 ${value(trend.recentFlexion)}，前期均值 ${value(trend.previousFlexion)}，变化 ${value(trend.changeDegrees)}。`,
    `【风险】${levels[risk.level]}，复核评分 ${value(risk.score, " 分")}。${risk.factors.map(f => f.name + "（" + f.evidence + "）").join("、") || "未列出风险因素，不代表无风险。"}`,
    ...warnings.map(w => `【${w.severity} · ${w.title}】${w.evidence}`),
    "仅供人工复核，非疾病诊断，不替代医护评估或治疗处方。",
  ].filter(Boolean).join("\n");

  const has = (code: typeof warnings[number]["code"]) => warnings.some(w => w.code === code);
  const recommendation = [
    has("POSSIBLE_FALL_IMPACT") && "疑似跌倒冲击，暂停训练，先确认人员安全及是否受伤，联系医护人员核查，不能仅凭冲击确认跌倒。",
    has("PAIN_HIGH") && "疼痛较高，暂停当前动作，记录疼痛部位、评分与出现时间，交由医护人员复核。",
    has("SENSOR_DETACHED") && "疑似滑落，核查截断点前后佩戴情况，固定双侧传感器并重新归零后复测。",
    has("SIX_AXIS_DEGRADED") && "六轴坏帧已过滤，检查供电与连接，对照原始记录复测。",
    has("DATA_STALE") && "数据已中断，请核对蓝牙连接、网关采集状态和离线队列。",
    training.repetitions === 0 && "未识别到完整屈伸，请先回看动作起止位置与缺帧情况，不能据此认定未训练。",
    !ready && "请核对双设备校准、时间同步和完整屈伸记录，未通过质量门前不得据此调整训练。",
    (trend.changeDegrees ?? 0) < 0 && "手工趋势回退，请在相同体位与测量条件下复核，向康复团队反馈。",
    ready && gap != null && (gap > 0 ? "请治疗师核对屈曲目标和动作质量，不强行追求角度。" : "核对重复动作的一致性，不自行增加负荷。"),
    ready && (rom.extensionDeficit ?? 0) > 0 && "请治疗师复核伸直位和传感器零位，区分佩戴偏差与活动受限。",
    "由医护人员人工复核后按既定处方训练，记录屈伸次数、活动时间及不适。",
  ].filter(Boolean).join("\n");
  return { provider: "local:clinical-evidence-v1", report, recommendation };
}

function parseOutput(text: string) {
  const clean = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "").trim()
    .replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return resultSchema.parse(JSON.parse(clean));
}

const instruction = [
  "仅依据去标识化证据输出严格中文 JSON {\"report\":\"...\",\"recommendation\":\"...\"}，不得补造事实。",
  "说明活动度、训练量、风险、质量门、可信边界及人工复核步骤。质量门未通过时仅作技术复核。",
  "保留所有安全警告，明确非疾病诊断，不替代医护评估，不调整处方。",
].join("");

export async function generateClinicalAiAnalysis(evidence: Evidence, env: Environment = process.env) {
  const key = env.OPENROUTER_API_KEY?.trim() || env.AI_RESPONSES_API_KEY?.trim();
  if (!key || key === "your-provider-api-key") return buildDeterministicClinicalAnalysis(evidence);

  const base = env.AI_RESPONSES_BASE_URL?.trim().replace(/\/+$/, "") || "https://api.openai.com";
  const router = Boolean(env.OPENROUTER_API_KEY?.trim() || key.startsWith("sk-or-")
    || /openrouter\.ai/i.test(base) || /openrouter\.ai/i.test(env.OPENROUTER_BASE_URL ?? ""));
  const responses = !router && /^https:\/\/api\.openai\.com(?:\/|$)/i.test(base);
  const v1 = base.endsWith("/v1") ? base : base + "/v1";
  const url = router ? "https://openrouter.ai/api/v1/chat/completions"
    : responses ? (base.endsWith("/v1/responses") ? base : v1 + "/responses")
    : base.endsWith("/chat/completions") ? base : v1 + "/chat/completions";
  const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: "Bearer " + key };
  if (router) {
    headers["HTTP-Referer"] = env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    headers["X-Title"] = "TKA Rehab Platform";
  } else if (responses && env.AI_RESPONSES_ACTOR_AUTHORIZATION) {
    headers["x-openai-actor-authorization"] = env.AI_RESPONSES_ACTOR_AUTHORIZATION;
  }
  const models = router ? [env.OPENROUTER_MODEL?.trim(), ...freeModels] : [env.AI_RESPONSES_MODEL || "gpt-5.5"];
  const messages = [{ role: "system", content: instruction }, { role: "user", content: JSON.stringify(evidence) }];
  for (const model of new Set(models)) {
    if (!model) continue;
    try {
      const response = await fetch(url, {
        method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(router ? 12000 : 45000),
        body: JSON.stringify(responses ? {
          model, store: false, reasoning: { effort: env.AI_RESPONSES_REASONING_EFFORT || "xhigh" },
          input: messages.map(({ role, content }) => ({ role, content: [{ type: "input_text", text: content }] })),
        } : { model, messages }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) break;
        continue;
      }
      const payload = await response.json();
      const text = responses ? payload.output_text?.trim() || payload.output
        ?.flatMap((item: { content?: unknown[] }) => item.content ?? [])
        .find((part: { type: string }) => part.type === "output_text")?.text
        : payload.choices?.[0]?.message?.content;
      const provider = router ? "openrouter" : responses ? "responses" : "chat";
      return { provider: provider + ":" + model, ...parseOutput(text) };
    } catch {
      // Never log request data, credentials or model output.
    }
  }
  return buildDeterministicClinicalAnalysis(evidence);
}
