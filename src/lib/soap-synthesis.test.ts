import assert from "node:assert/strict";
import test from "node:test";
import type { SafetyRecord } from "./clinical-safety";
import type { KoosJrRecord } from "./koos-jr";
import type { KneeDataPoint } from "./rehab";
import { buildDataDrivenSoapDraft as build } from "./soap-synthesis";

const patient = { id: "p", surgeryDate: "2026-01-01", targetFlexion: 105 };
const input = { patient, records: [], now: new Date("2026-01-26") };
const row: KneeDataPoint = {
  id: "1", patientId: "p", recordedAt: "2026-01-25", source: "MANUAL", flexionAngle: 89,
  extensionAngle: 4, painScore: 0, activityFrequency: null, activityDuration: null, batteryLevel: null, signalStrength: null,
};

test("missing observations remain unknown and do not become negative findings", () => {
  const draft = build(input);
  assert.match(draft.subjective, /手工疼痛评分：暂无记录.*KOOS JR：暂无记录/);
  assert.match(draft.objective, /屈曲：暂无记录.*快筛红旗：暂无记录.*抗凝药：暂无记录.*AI 分析摘要：暂无记录/);
  assert.equal(draft.diagnosis, "");
  assert.match(draft.plan, /中期/);
});

test("exclude demo, future and unrelated rows while retaining explicit manual zero", () => {
  const records: KneeDataPoint[] = [{ ...row, source: "DEMO", painScore: 9 }, { ...row, patientId: "q", painScore: 6 },
    { ...row, recordedAt: "2027-01-01", painScore: 7 }, row];
  const draft = build({ ...input, records });
  assert.match(draft.subjective, /0\/10/);
  assert.match(draft.objective, /25 天.*第 4 周.*89°.*4°.*僵硬风险/);
  assert.equal(draft.diagnosis, "关节活动受限");
  assert.match(draft.plan, /手术团队/);
});

test("latest angle and manual pain are selected independently", () => {
  const draft = build({ ...input, records: [{ ...row, source: "HARDWARE", flexionAngle: 110, painScore: 9 },
    { ...row, recordedAt: "2026-01-21", painScore: 3 }] });
  assert.match(draft.subjective, /3\/10/);
  assert.match(draft.objective, /110°/);
  assert.equal(draft.diagnosis, "术后疼痛");
});

test("compare chronological KOOS JR scores without reordering the input", () => {
  const score: KoosJrRecord = { id: "a", patientId: "p", recordedAt: "2026-01-02", createdAt: "2026-01-02",
    score: 51.3, kind: "KOOS_JR", riskLevel: "MEDIUM", nurseReviewedAt: null, summary: "",
    payload: { answers: [1,1,1,1,1,1,1] } };
  const koosJr = Object.freeze([score, { ...score, recordedAt: "2026-01-20", score: 61.5 }]);
  assert.match(build({ ...input, koosJr }).subjective, /61.5 分.*\+10.2 分/);
  assert.match(build({ ...input, koosJr: [score] }).subjective, /变化：暂无记录/);
});

test("only use the selected patient's latest analysis and summarize its first line", () => {
  const latestAnalysis = { id: "report", patientId: "p", patientName: "test", createdAt: row.recordedAt,
    flexionAngle: 90, activityFrequency: 1, activityDuration: 1, painScore: 8, provider: "local",
    report: "结论摘要\n后续内容", recommendation: "" };
  const draft = build({ ...input, latestAnalysis });
  assert.match(draft.objective, /AI 分析摘要：结论摘要$/);
  assert.match(draft.subjective, /手工疼痛评分：暂无记录/);
  assert.doesNotMatch(build({ ...input, latestAnalysis: { ...latestAnalysis, patientId: "other" } }).objective, /结论摘要/);
});

test("safety flags override exercise suggestions and report anticoagulant status", () => {
  const safetyCheckin: SafetyRecord = {
    id: "s", patientId: "p", kind: "SAFETY_CHECKIN", score: null, summary: "", recordedAt: row.recordedAt,
    createdAt: row.recordedAt, nurseReviewedAt: null, riskLevel: "HIGH", payload: {
      peChestPainOrDyspnea: true, dvtCalfSwelling: true, dvtCalfTenderness: false, dvtCalfWarmth: false,
      woundRednessSpreading: false, woundDrainageOrOdor: false, woundDehiscence: false, feverOver383: false,
      temperatureC: null, anticoagulantTaken: "MISSED", anticoagulantName: null, painLocation: "MEDIAL",
      painContext: "NIGHT", woundPhotoDataUrl: null,
    },
  };
  const draft = build({ ...input, safetyCheckin });
  assert.match(draft.subjective, /内侧.*夜间/);
  assert.match(draft.objective, /PE.*DVT.*漏服/);
  assert.match(draft.plan, /120.*暂停跟练/);
});
