import assert from "node:assert/strict";
import test from "node:test";
import { evaluateTcmProtocol, tcmCheckinPayloadSchema } from "./tcm-protocol";
import type { SafetyCheckinPayload } from "./clinical-safety";

const normal: SafetyCheckinPayload = {
  peChestPainOrDyspnea: false, dvtCalfSwelling: false, dvtCalfTenderness: false, dvtCalfWarmth: false,
  woundRednessSpreading: false, woundDrainageOrOdor: false, woundDehiscence: false, feverOver383: false,
  temperatureC: null, anticoagulantTaken: "TAKEN", anticoagulantName: null, painLocation: "NONE",
  painContext: "REST", woundPhotoDataUrl: null,
};
const base = { surgeryDate: "2026-01-01", now: "2026-03-01", latestSafetyCheckin: normal };
const locked = "LOCKED_CONTRAINDICATED";

test("分期与热敷锁按北京时间自然日切换", () => {
  for (const [day, stage] of [[0,"ACUTE"],[14,"ACUTE"],[15,"SUBACUTE"],[42,"SUBACUTE"],[43,"RECOVERY"]] as const) {
    const p = evaluateTcmProtocol({ ...base, now: new Date(Date.UTC(2026, 0, day, 16)) });
    assert.equal(p.postOpDay, day);
    assert.equal(p.stage, stage);
    assert.equal(p.modules.heat_fumigation.status === locked, day <= 14);
    assert.equal(Object.keys(p.modules).length, 6);
  }
});

test("单项切口、血栓、肺栓塞红旗同时锁定按揉与热敷，发热锁热敷", () => {
  for (const key of ["peChestPainOrDyspnea","dvtCalfSwelling","dvtCalfTenderness","dvtCalfWarmth",
    "woundRednessSpreading","woundDrainageOrOdor","woundDehiscence","feverOver383","temperatureC"]) {
    const p = evaluateTcmProtocol({ ...base, latestSafetyCheckin: { ...normal, [key]: key === "temperatureC" ? 38.3 : true } });
    assert.equal(p.modules.heat_fumigation.status, locked);
    assert.ok(p.modules.heat_fumigation.lockReason);
    if (!["temperatureC","feverOver383"].includes(key)) assert.equal(p.modules.acupoint_massage.status, locked);
    if (key === "peChestPainOrDyspnea") assert.match(p.alert!, /120/);
  }
});

test("缺快筛、手术日期错误时不放行热敷和按揉", () => {
  for (const input of [{ latestSafetyCheckin: null }, { surgeryDate: "bad" }, { surgeryDate: "2027-01-01" }]) {
    const { modules } = evaluateTcmProtocol({ ...base, ...input });
    assert.equal(modules.heat_fumigation.status, locked);
    assert.equal(modules.acupoint_massage.status, locked);
  }
});

test("抗凝与既往史提示、疼痛和伸膝卡点个性化", () => {
  const latestRecord = { flexionAngle: 85, extensionAngle: 8, painScore: 7 };
  const { modules } = evaluateTcmProtocol({ ...base, latestRecord });
  for (const m of [modules.heat_fumigation, modules.dietary_therapy]) assert.match(m.herbDrugWarning!, /三七.*当归.*川芎.*出血.*医生.*药师/);
  assert.match(modules.ice_elevation.personalizedTip, /7\/10/);
  const p = evaluateTcmProtocol({ ...base, latestRecord: { ...latestRecord, painScore: null },
    latestSafetyCheckin: { ...normal, anticoagulantTaken: "NOT_PRESCRIBED" }, pastMedicalHistory: "糖尿病" });
  assert.match(p.movement, /8°/);
  assert.equal(p.modules.dietary_therapy.herbDrugWarning, null);
  assert.equal(p.modules.dietary_therapy.status, "CAUTION");
});

test("打卡契约严格限制范围、项目、水温和额外字段", () => {
  const p = { itemId: "heat_fumigation", action: "COMPLETED", durationMinutes: 1, waterTempC: 35, note: "好".repeat(200) };
  assert.ok(tcmCheckinPayloadSchema.safeParse(p).success);
  assert.ok(tcmCheckinPayloadSchema.safeParse({ ...p, durationMinutes: 60, waterTempC: 42 }).success);
  for (const extra of [{ itemId: "daily_living" },{ itemId: "fake" },{ action: "fake" },{ durationMinutes: 0 },
    { durationMinutes: 61 },{ waterTempC: 34.9 },{ waterTempC: 42.1 },{ note: p.note + "！" },{ status: "PRIORITY" }]) {
    assert.equal(tcmCheckinPayloadSchema.safeParse({ ...p, ...extra }).success, false);
  }
});
