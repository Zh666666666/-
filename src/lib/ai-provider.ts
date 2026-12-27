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
  const m = evidence.metrics.movementQuality;
  const has = (code: typeof warnings[number]["code"]) => warnings.some(w => w.code === code);
  const urgent = has("POSSIBLE_FALL_IMPACT") || has("PAIN_HIGH");
  const offset = m?.zeroOffsetSuspect;
  const reset = "在舒适范围内把双腿完全伸直，静止 2 秒后重新归零复测，不要硬压。";
  const hold = m?.meanPeakHoldSeconds;
  const trendText = {
    IMPROVING: "后几次比开始时弯得更深。",
    STEADY: "前后几次的幅度接近。",
    FATIGUING: "后几次弯得浅了些，留意是否累了或不舒服。",
    INSUFFICIENT: "",
  };
  const levels = { INSUFFICIENT_DATA: "证据不足", STABLE: "稳定", WATCH: "需关注", HIGH: "优先复核" };
  const gap = rom.peakFlexion == null ? null : Math.round((target - rom.peakFlexion) * 10) / 10;
  const comparison = gap == null ? "无法比较" : gap > 0 ? `距目标差 ${gap}°` : "达到参考角度";
  const summary = urgent ? "请先暂停训练，确认有无受伤或疼痛加重。"
    : offset ? "这次膝盖活动的范围可能比读数看起来更大，先复测，别急着加量。"
    : ready && rom.peakFlexion != null ? `这次膝盖弯到了约 ${rom.peakFlexion}°，${comparison}，按医护计划慢慢来。`
    : "先核对佩戴和记录，再看恢复进度。";
  const review = [
    !ready && "记录核验未通过，仅供复核。",
    offset && `开始计量时腿可能还弯着，来回经过起点会让读数偏小。实测全行程约 ${m.signedRomDeg}°，说的是从伸到弯走过的角度。先别担心，读数偏小不等于关节僵硬。${reset}`,
    has("SENSOR_DETACHED") && "传感器可能滑落，已自动剔除受影响的末段。",
    m && m.smoothnessScore != null
      ? `按伸直到弯曲再伸直的过程复盘了 ${m.cycles.length} 次，${m.smoothnessScore >= 85 ? "整体比较平稳" : "节奏有些起伏"}。${trendText[m.progressionTrend]}`
      : "完整动作记录不足，还看不出动作是否平稳、停留多久或快慢如何。",
    hold != null && `弯到最高处平均停了 ${hold} 秒，${hold < 3 ? "短于" : hold <= 5 ? "落在" : "长于"} 3–5 秒的牵伸参考范围。具体时长听医护安排。`,
    m && m.meanFlexionSpeedDps != null && `弯腿平均每秒 ${m.meanFlexionSpeedDps}°，伸腿每秒 ${m.meanExtensionSpeedDps}°。${m.excessiveSpeed ? "有一阵偏快，回程也要轻轻控制住。" : "没有看到明显过快的动作。"}`,
  ].filter(Boolean).join("");
  const report = [
    `【一句话结论】${summary}`,
    `【现在能做什么（生活能力对照）】${m ? m.functionalMilestone.label + "：" + m.functionalMilestone.everydayMeaning + "仅作幅度对照，请勿据此自行尝试。" : "暂时无法判断，等复测后再和治疗师一起看。"}`,
    `【动作细节复盘】${review}`,
    [
      `【医护专业速览】ROM ${value(rom.value)}，P95 ${value(rom.peakFlexion)}，P05 ${value(rom.minimumFlexion)}，伸直缺失 ${value(rom.extensionDeficit)}`,
      `全行程 ${value(m?.signedRomDeg ?? null)}，原始次数 ${value(training.repetitions, " 次")}，保持时长 ${value(hold ?? null, " 秒")}，数据质量分 ${q.score}/100，平稳度 ${value(m?.smoothnessScore ?? null, " 分")}`,
      offset ? "零偏待复测，暂缓目标比较" : `目标 ${target}°，${comparison}，完成度 ${value(rom.targetCompletionPercent, "%")}`,
      `近期变化 ${value(trend.changeDegrees)}，风险${levels[risk.level]}`,
      ...risk.factors.filter(f => !offset || !["伸直缺失", "目标屈曲差距"].includes(f.name)).map(f => f.name + " " + f.evidence),
      ...warnings.map(w => w.title),
      evidence.reconstructionNote,
      "非疾病诊断，不替代医护评估或处方。",
    ].filter(Boolean).join(" · "),
  ].join("\n");

  const recommendation = [
    [
      has("POSSIBLE_FALL_IMPACT") && "检测到冲击，先确认是否跌倒或受伤，联系医护人员。",
      has("PAIN_HIGH") && "疼痛较重，请停练并告诉医护人员疼在哪里、有多痛。",
      (has("ROM_REGRESSION") || (trend.changeDegrees ?? 0) < 0) && "近期趋势回退，请带上前后记录让治疗师复核。",
    ].filter(Boolean).join("") || "请把这次记录和练习时的感受告诉治疗师，按原计划练习，不追求更大角度。",
    [
      has("SENSOR_DETACHED") && "检查滑落处，重新固定两条绑带。",
      has("SIX_AXIS_DEGRADED") && "已过滤坏帧（异常读数），请检查供电和连接。",
      has("DATA_STALE") && "记录中断，请检查蓝牙连接。",
      offset || !ready ? `请先让医护人员核对佩戴，${reset}` : "复测前请确认绑带贴合、位置没变。",
    ].filter(Boolean).join(""),
    urgent || !ready ? "等医护人员确认安全后再继续，不凭这次读数调整训练。"
      : m?.excessiveSpeed ? "下一次放慢一点，弯腿和伸腿都要轻，别让小腿突然落下。"
      : hold != null && hold < 3 ? "若治疗师已安排牵伸，可在舒服的位置轻数 3–5 秒，疼就停。" : "动作之间歇一歇，累了就停，不用凑次数。",
    "如发热、伤口渗液或腿部红肿疼痛加重，请停练并尽快就医。突发胸痛或呼吸困难请立即呼叫急救。本解读非疾病诊断。",
  ].map((line, i) => `${i + 1}. ${line}`).join("\n");
  return { provider: "local:clinical-evidence-v1", report, recommendation };
}

function parseOutput(text: string) {
  const clean = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "").trim()
    .replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return resultSchema.parse(JSON.parse(clean));
}

const instruction = [
  "你是三甲医院骨科术后康复主管护师与生物力学解读顾问。仅依据去标识化证据，严格输出中文 JSON {\"report\":\"...\",\"recommendation\":\"...\"}，不得补造事实。",
  "用患者和家属 3 秒能看懂的温暖中文短句。report 严格按以下四段分行，前三段禁用 ROM、P95、P05、ms、四元数、质量门等工程术语。",
  "【一句话结论】安全优先，疑似跌倒或高痛先停练核查。核验未通过仅供技术复核，不下恢复结论。",
  "【现在能做什么（生活能力对照）】结合 movementQuality.functionalMilestone 举生活例子，只对照幅度，不承诺能独立活动。",
  "【动作细节复盘】结合平稳度、折返、前后变化、屈伸速度和过快动作，说明最高处平均停留与 3–5 秒牵伸参考的差距，时长遵医嘱。数据不足直说。",
  "zeroOffsetSuspect 为真时，安抚说明起点可能还弯着，读数偏小不等于僵硬，写出 signedRomDeg 实测全行程，不等同绝对屈曲角。教双腿舒适地完全伸直静止 2 秒后重新归零复核，不强压。疑似滑落说明已自动剔除尾段。",
  "【医护专业速览】末尾单行紧凑列 ROM、P95、P05、全行程、原始次数、保持时长、质量分、风险和复核限制。保留全部预警，区分重构周期与原始次数。",
  "recommendation 给 3–4 条分行编号的具体关怀建议，非疾病诊断，不替代医护评估或调整处方。发热、伤口渗液、腿部红肿疼痛加重停练尽快就医，突发胸痛或呼吸困难立即呼叫急救。",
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
