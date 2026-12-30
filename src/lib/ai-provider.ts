import { z } from "zod";
import type { buildAiProviderEvidence } from "./ai-evidence";

type Evidence = ReturnType<typeof buildAiProviderEvidence> & { reconstructionNote?: string };
type Environment = Record<string, string | undefined>;

const freeModels = [
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "z-ai/glm-5.3:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "google/gemma-4-26b-a4b-it:free",
  "openrouter/free",
];

const resultSchema = z.object({
  report: z.string().trim().min(1),
  recommendation: z.string().trim().min(1),
}).strict();

const value = (n: number | null, unit = "°") => n == null ? "证据不足" : n + unit;

function assessmentFlags({ dataQuality, warnings, movementQuality, rom }: Evidence["metrics"]) {
  const has = (code: typeof warnings[number]["code"]) => warnings.some(w => w.code === code);
  const ready = dataQuality.measurementStatus === "READY" && dataQuality.calibrationStatus === "GOOD";
  const urgent = has("POSSIBLE_FALL_IMPACT") || has("PAIN_HIGH");
  const offset = movementQuality?.zeroOffsetSuspect || has("ZERO_OFFSET_SUSPECT");
  const slipped = has("SENSOR_DETACHED");
  const recheck = offset || slipped || !ready || rom.peakFlexion == null || has("DATA_STALE");
  return { has, ready, urgent, offset, slipped, recheck };
}

export function buildDeterministicClinicalAnalysis(evidence: Evidence) {
  const { rom, training, trend, risk, warnings, dataQuality: q, movementQuality: m } = evidence.metrics;
  const target = evidence.patientContext.targetFlexion;
  const { has, ready, urgent, offset, slipped, recheck } = assessmentFlags(evidence.metrics);
  const reset = "请家人帮忙固定好两条绑带，松紧要舒服。把腿尽量伸直，不要硬压，静止 2 秒后再测一次。";
  const hold = m?.meanPeakHoldSeconds;
  const levels = { INSUFFICIENT_DATA: "证据不足", STABLE: "稳定", WATCH: "需关注", HIGH: "优先复核" };
  const gap = rom.peakFlexion == null ? null : Math.round((target - rom.peakFlexion) * 10) / 10;
  const comparison = gap == null ? "无法比较" : gap > 0 ? `距目标差 ${gap}°` : "达到参考角度";
  const tight = gap != null && gap > 0;
  const bent = (rom.extensionDeficit ?? 0) > 0;
  const short = hold != null && hold < 3;
  const unsteady = m?.excessiveSpeed || (m?.smoothnessScore != null && m.smoothnessScore < 85);
  const regression = has("ROM_REGRESSION") || (trend.changeDegrees ?? 0) < 0;
  const summary = urgent ? "请立刻停练，先确认安全。"
    : offset || slipped ? "先别慌，" + (offset ? "起步时腿可能没放平" : "绑带可能滑了") + "，不代表腿变差。"
    : recheck ? "这次没测清楚，先核对再判断。"
    : regression || risk.level === "HIGH" ? "这次需要医护人员再看一看，先别加量。"
    : tight || bent ? "这次膝盖还有点紧，术后很常见，别着急。"
    : unsteady || short ? "这次弯得够了，动作可以再慢一点。"
    : m?.smoothnessScore != null ? "这次弯腿达到目标，动作也比较稳当。"
    : "这次弯腿达到目标了，动作稳不稳还看不清。";

  const safety = [
    has("POSSIBLE_FALL_IMPACT") && "记录里有一次突然的撞动，请确认有没有跌倒或受伤。",
    has("PAIN_HIGH") && "这次疼痛较重，忍痛练可能更不舒服。",
  ].filter(Boolean).join("");
  const why = urgent ? safety : recheck ? [
    offset && "开始时腿可能还弯着或在动，测出的幅度就会偏小。",
    slipped && "绑带可能滑了，最后一段测不准，已自动剔除。",
    !offset && !slipped && "可能是佩戴位置没对好，或中间漏记了一段，不能靠这次结果看恢复。",
  ].filter(Boolean).join("") : [
    tight && "膝盖还没弯到目标。术后轻微肿胀、怕疼或周围的筋还紧，都会让下台阶、坐矮凳有点费劲。",
    bent && "这次腿没伸直。腿后侧发紧、大腿前面没劲，或膝盖窝常垫枕头，都可能让走路时腿发酸。",
    short && "弯到头就松开，像拉橡皮筋刚拉一下就松手，筋还没来得及慢慢拉开。",
    unsteady && (m?.excessiveSpeed ? "这次动作有点快。" : "这次动作不太稳。") + "可能是肌肉累了，或怕疼想快点放下。",
    m?.progressionTrend === "FATIGUING" && "后几次弯得浅了些，可能是累了。",
    regression && "这次比前阵子弯得少，疼痛和疲劳都可能影响发挥。",
  ].filter(Boolean).join("") || "这次弯得够深。术后腿力还在恢复，起身时仍可能觉得吃力。";

  const daily = urgent ? "先在安全处休息，请家人陪着，别试走或上下台阶。"
    : recheck || !m ? "暂时看不准走路、坐椅子或上下台阶是否合适。请按医护安排活动，疼就停。"
    : m.functionalMilestone.everydayMeaning + "这里只对照弯腿幅度，请按医嘱量力而行，疼就停。";
  const adjust = urgent ? "请家人陪您联系医护人员，确认安全前不要再练或重测。"
    : recheck ? (has("DATA_STALE") ? "请家人检查设备连接。" : "") + reset + (!ready ? "这次记录未通过核对，请让医护人员先看一下。" : "")
    : [
      "按医护教的动作，数 1、2、3 慢慢弯，再数 1、2、3 慢慢放。",
      short && "若医护安排了拉伸，在有点紧但不疼的地方稳住 3 到 5 秒。",
      bent && "若医护允许，休息时在脚后跟垫小毛巾卷，膝盖窝不垫枕头。",
      "疼就停，别硬压。",
    ].filter(Boolean).join("");
  const report = [
    "【关节现在正不正常】" + summary,
    "【为什么会这样（常见原因与感受）】" + why,
    "【现在大概能做什么】" + daily,
    "【在家怎么一步步调整动作】" + adjust,
    [
      `【医护专业速览】ROM ${value(rom.value)}，P95 ${value(rom.peakFlexion)}，P05 ${value(rom.minimumFlexion)}，伸直缺失 ${value(rom.extensionDeficit)}`,
      `全行程 ${value(m?.signedRomDeg ?? null)}，原始次数 ${value(training.repetitions, " 次")}，保持时长 ${value(hold ?? null, " 秒")}，数据质量分 ${q.score}/100，平稳度 ${value(m?.smoothnessScore ?? null, " 分")}`,
      offset ? "零偏待复测，暂缓目标比较" : `目标 ${target}°，${comparison}，完成度 ${value(rom.targetCompletionPercent, "%")}`,
      `近期变化 ${value(trend.changeDegrees)}，风险${levels[risk.level]}`,
      ...risk.factors.filter(f => !offset || !["伸直缺失", "目标屈曲差距"].includes(f.name)).map(f => f.name + " " + f.evidence),
      ...warnings.map(w => w.title),
      slipped && "滑落末段已自动剔除",
      evidence.reconstructionNote?.replace(/[\r\n]+/g, " "),
      "非疾病诊断，不替代医护评估或处方。",
    ].filter(Boolean).join(" · "),
  ].join("\n");

  const recommendation = [
    urgent ? "停练并联系医护人员。" + (has("POSSIBLE_FALL_IMPACT") ? "确认有无跌倒受伤。" : "") + (has("PAIN_HIGH") ? "说清疼痛位置。" : "")
      : recheck ? "请家人帮忙核对佩戴，先别加量。"
      : unsteady ? "放慢弯腿和伸腿的速度，累了就歇一歇。"
      : short ? "按治疗师交代的时间停一停，再慢慢放下。"
      : "照医护计划慢慢练，累了歇一歇。",
    [
      slipped && "告诉护士绑带可能滑落。",
      has("SIX_AXIS_DEGRADED") && "请家人检查设备连接（已过滤坏帧）。",
      regression && "请治疗师复核近期趋势回退的原因。",
    ].filter(Boolean).join("") || (urgent ? "等医护确认安全再练。" : recheck ? "请护士确认记录是否可靠。" : "记下哪里发紧或疼，复诊时告诉医生。"),
    "留意发热、伤口渗液或腿部红肿热痛加重，出现任何一项请停练并立刻就医。",
    "遇到胸痛或呼吸困难，立即呼叫急救。本解读非疾病诊断，不能替代医嘱。",
  ].map((line, i) => `${i + 1}. ${line}`).join("\n");
  return { provider: "local:clinical-evidence-v1", report, recommendation };
}

function parseOutput(text: string) {
  const clean = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "").trim()
    .replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return resultSchema.parse(JSON.parse(clean));
}

const instruction = [
  '你是三甲医院骨科康复护师，面对刚做膝关节置换的70岁老人和家属。只依据去标识化证据，输出严格中文 JSON {"report":"...","recommendation":"..."}。不编造症状，不诊断，不改处方。',
  "report 严格五行，每行以下列标题开头。前四行用能直接念给老人听的短句，禁用英文、ROM、P95、P05、ms、°/s、坏帧、质量门、四元数、零偏等工程术语。",
  "【关节现在正不正常】三秒能听懂的一句话。疑似跌倒或高痛先立刻停练确认安全。起点偏或绑带滑落不代表腿变差。核验未通过不评价恢复。否则结合目标和动作说稳当或术后常见偏紧，别慌。",
  "【为什么会这样（常见原因与感受）】只解释本次问题，用可能而非断言。弯不深可能轻肿、怕疼或筋紧，下台阶坐矮凳费劲。伸不直可能腿后筋紧、大腿前侧没劲或膝窝垫枕，久走发酸。停留短像拉橡皮筋刚拉就松。快或抖可能累了或怕疼。起步腿在动或绑带滑动会测不准。",
  "【现在大概能做什么】结合 functionalMilestone 对照屋里平地走、坐椅子、上下台阶、穿袜子，结合疼痛腿力量力而行，不保证独立完成。核验不足、起点偏或滑落先复测。",
  "【在家怎么一步步调整动作】按问题选口诀。数1、2、3慢弯慢放。医嘱允许拉伸才在微紧不痛处停3到5秒。伸不直可遵医嘱脚跟垫毛巾卷，膝窝不垫枕头。起点偏或滑落先固定绑带，舒适伸直静止2秒再测，不硬压。高痛或疑似跌倒只讲停练求助，不练不复测。",
  "【医护专业速览】仅末行列ROM、P95、P05、全行程、原始次数、保持时长、质量分、平稳度、风险和全部预警。全行程不等于绝对屈曲角。",
  "recommendation 给4条分行编号短句，以动词开头，温暖具体，不用术语。前两条针对本次情况。第3条发热、伤口渗液或腿红肿热痛加重停练立刻就医。第4条胸痛或呼吸困难立即呼叫急救，声明非疾病诊断。",
].join("\n");

// Keep measurements and safety language grounded in the same evidence as the offline report.
function checkRouterOutput(provider: string, output: z.infer<typeof resultSchema>, evidence: Evidence) {
  const local = buildDeterministicClinicalAnalysis(evidence);
  const { urgent, recheck } = assessmentFlags(evidence.metrics);
  if (urgent || recheck) return local;
  const template = local.report.split("\n");
  const lines = output.report.split(/\r?\n/).map((line, i) => i < 4 ? line.replace(/°(?!\/s)/g, "度") : line);
  const steps = output.recommendation.split(/\r?\n/).map(step => step.trim().replace(/°(?!\/s)/g, "度"));
  const jargon = /[a-z°]|坏帧|质量门|四元数|零偏|全行程|平稳度|毫秒/i;
  if (lines.length !== 5 || lines.some((line, i) => {
    const heading = template[i].split("】")[0] + "】";
    return !line.startsWith(heading) || !line.slice(heading.length).trim() || line.slice(heading.length).includes("【") || (i < 4 && jargon.test(line));
  }) || steps.length < 3 || steps.length > 4 || steps.some((step, i) =>
    !/^\d[.、．)]\s*\S/.test(step) || Number(step[0]) !== i + 1 || jargon.test(step))) {
    throw new Error("Invalid clinical report format");
  }
  return {
    provider,
    report: [...lines.slice(0, 4), template[4]].join("\n"),
    recommendation: [...steps.slice(0, 2), ...local.recommendation.split("\n").slice(2)].join("\n"),
  };
}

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
  const deadline = router ? Date.now() + 18_000 : Number.POSITIVE_INFINITY;
  for (const model of new Set(models)) {
    if (!model) continue;
    const remaining = deadline - Date.now();
    if (router && remaining < 1500) break;
    const timeoutMs = router ? Math.min(10_000, remaining) : 45_000;
    try {
      const response = await fetch(url, {
        method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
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
      const parsed = parseOutput(text);
      if (router) return checkRouterOutput("openrouter:" + model, parsed, evidence);
      return { provider: (responses ? "responses:" : "chat:") + model, ...parsed };
    } catch {
      // Never log request data, credentials or model output.
    }
  }
  return buildDeterministicClinicalAnalysis(evidence);
}
