import assert from "node:assert/strict";
import test from "node:test";
import { buildAiProviderEvidence } from "./ai-evidence";
import { buildDeterministicClinicalAnalysis, generateClinicalAiAnalysis } from "./ai-provider";
import { calculateMovementQuality } from "./movement-quality";
import { calculateRehabMetrics } from "./rehab-metrics";

const evidence = buildAiProviderEvidence({
  targetFlexion: 110, surgicalSide: "LEFT", sessionStatus: "COMPLETED",
  sessionStartedAt: new Date(0), sessionEndedAt: new Date(10000), samples: [],
  metrics: calculateRehabMetrics({ samples: [], clinicalRecords: [] }),
});
const result = { report: "监测", recommendation: "复核" };
const chat = (content = JSON.stringify(result)) => Response.json({ choices: [{ message: { content } }] });

test("OpenRouter honors preferred model and rotates after rate limit, 5xx, timeout and malformed content", async t => {
  const ready = structuredClone(evidence);
  Object.assign(ready.metrics.dataQuality, { measurementStatus: "READY", calibrationStatus: "GOOD" });
  ready.metrics.rom.peakFlexion = 110;
  ready.metrics.warnings = [];
  const { report, recommendation } = buildDeterministicClinicalAnalysis(ready);
  const valid = { report, recommendation };
  const models: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    const headers = new Headers(init.headers);
    assert.ok(headers.get("HTTP-Referer") && headers.get("X-Title"));
    models.push(JSON.parse(String(init.body)).model);
    switch (models.length) {
      case 1: return new Response(null, { status: 429 });
      case 2: return new Response(null, { status: 503 });
      case 3: throw new DOMException("timeout", "TimeoutError");
      case 4: return chat("bad json");
      case 5: return chat('{"report":" ","recommendation":"ok"}');
      case 6: return chat(JSON.stringify({ ...valid, report: valid.report.replace("】", "】P95") }));
      default: return chat('<think>ignore {}</think>\n```json\n' + JSON.stringify(valid) + '\n```');
    }
  });
  const response = await generateClinicalAiAnalysis(ready, { OPENROUTER_MODEL: "first", OPENROUTER_API_KEY: "test" });
  assert.deepEqual(response, { ...valid, provider: "openrouter:openrouter/free" });
  assert.deepEqual(models, ["first", "nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free",
    "google/gemma-4-31b-it:free", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "google/gemma-4-26b-a4b-it:free", "openrouter/free"]);
});

test("no key and exhausted free models return the same evidence-based report", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 429 }));
  const local = buildDeterministicClinicalAnalysis(evidence);
  assert.equal(local.provider, "local:clinical-evidence-v1");
  assert.match(local.report, /未通过.*\n.*ROM 证据不足/);
  assert.deepEqual(await generateClinicalAiAnalysis(evidence, {}), local);
  assert.equal(fetch.mock.callCount(), 0);
  for (const env of [{ AI_RESPONSES_API_KEY: "sk-or-test" }, { AI_RESPONSES_API_KEY: "test", AI_RESPONSES_BASE_URL: "https://openrouter.ai" },
    { AI_RESPONSES_API_KEY: "test", OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1" }]) {
    assert.deepEqual(await generateClinicalAiAnalysis(evidence, env), local);
  }
  assert.equal(fetch.mock.callCount(), 18);
});

test("Responses and compatible chat retain their respective protocols", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    urls.push(url);
    const body = JSON.parse(String(init.body));
    return body.input ? Response.json({ output: [{ content: [{ type: "output_text", text: JSON.stringify(result) }] }] }) : chat();
  });
  const env = { AI_RESPONSES_API_KEY: "test", AI_RESPONSES_MODEL: "model" };
  assert.deepEqual(await generateClinicalAiAnalysis(evidence, env), { ...result, provider: "responses:model" });
  assert.deepEqual(await generateClinicalAiAnalysis(evidence, { ...env, AI_RESPONSES_BASE_URL: "https://example.org/v1/" }),
    { ...result, provider: "chat:model" });
  assert.deepEqual(urls, ["https://api.openai.com/v1/responses", "https://example.org/v1/chat/completions"]);
});

test("local analysis preserves zeroes, trends, risk and warning actions", () => {
  const metrics = structuredClone(evidence.metrics);
  Object.assign(metrics.rom, { value: 90, peakFlexion: 90, extensionDeficit: 0, targetCompletionPercent: 81.8 });
  metrics.trend.changeDegrees = -5;
  metrics.risk.factors.push({ name: "疼痛负担", evidence: "7/10", points: 10 });
  for (const code of ["POSSIBLE_FALL_IMPACT", "PAIN_HIGH", "SENSOR_DETACHED", "SIX_AXIS_DEGRADED"] as const) {
    metrics.warnings.push({ code, severity: "HIGH", title: code, evidence: "模拟", action: "", requiresHumanConfirmation: true });
  }
  const { report, recommendation } = buildDeterministicClinicalAnalysis({ ...evidence, metrics });
  for (const term of ["90°", "20°", "81.8%", "伸直缺失 0°", "-5°", "7/10", "非疾病诊断"]) assert.ok(report.includes(term));
  for (const term of ["跌倒", "疼痛", "滑落", "坏帧", "趋势回退"]) assert.ok(recommendation.includes(term));
});

test("patient sections explain limited movement, keep handoff data separate and prioritize safety", () => {
  const metrics = structuredClone(evidence.metrics);
  Object.assign(metrics.dataQuality, { measurementStatus: "READY", calibrationStatus: "GOOD" });
  Object.assign(metrics.rom, { peakFlexion: 95, extensionDeficit: 5 });
  metrics.warnings = [];
  const movement = calculateMovementQuality([5, 5, 30, 65, 95, 95, 50, 5, 5].map((pitch, i) => ({
    at: i * 500, flexionAngle: pitch, thigh: { roll: 0, pitch: 0 }, shank: { roll: 0, pitch },
  })), 95);
  assert.ok(movement);
  metrics.movementQuality = { ...movement, excessiveSpeed: true, meanPeakHoldSeconds: 1 };
  const { report, recommendation } = buildDeterministicClinicalAnalysis({ ...evidence, metrics });
  const lines = report.split("\n");
  assert.equal(lines.length, 5);
  assert.doesNotMatch(lines.slice(0, 4).join(""), /[a-z°]|坏帧|质量门|四元数/i);
  assert.match(lines[1], /矮凳.*腿后侧.*橡皮筋.*快/);
  assert.match(lines[2], /椅子.*台阶.*疼/);
  assert.match(lines[3], /慢慢弯.*3 到 5 秒.*脚后跟/);
  assert.match(lines[4], /ROM.*P95.*P05.*全行程.*原始次数.*保持时长.*质量分.*平稳度.*风险/);
  assert.match(recommendation, /^1\..*\n2\..*\n3\..*发热.*伤口渗液.*红肿热痛.*立刻就医.*\n4\..*胸痛.*呼吸困难.*立即呼叫急救.*非疾病诊断/);
  metrics.warnings.push({ code: "PAIN_HIGH", title: "高痛", severity: "HIGH", action: "", evidence: "", requiresHumanConfirmation: true });
  const urgent = buildDeterministicClinicalAnalysis({ ...evidence, metrics });
  assert.match(urgent.report, /^【关节现在正不正常】请立刻停练/);
  assert.doesNotMatch(urgent.report, /慢慢弯|拉伸|慢慢放/);
});
