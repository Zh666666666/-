import assert from "node:assert/strict";
import test from "node:test";
import { evaluateSafetyCheckin as assess, safetyCheckinSchema, type SafetyCheckinPayload } from "./clinical-safety";

const normal: SafetyCheckinPayload = {
  peChestPainOrDyspnea: false, dvtCalfSwelling: false, dvtCalfTenderness: false, dvtCalfWarmth: false,
  woundRednessSpreading: false, woundDrainageOrOdor: false, woundDehiscence: false, feverOver383: false,
  temperatureC: null, anticoagulantTaken: "TAKEN", anticoagulantName: null, painLocation: "NONE",
  painContext: "REST", woundPhotoDataUrl: null,
};

test("PE overrides concurrent flags and preserves all triage labels", () => {
  const result = assess({ ...normal, peChestPainOrDyspnea: true, dvtCalfWarmth: true, feverOver383: true });
  assert.equal(result.code, "PE_EMERGENCY");
  assert.equal(result.severity, "CRITICAL");
  assert.match(result.summary, /120/);
  assert.deepEqual(result.flags, ["PE_EMERGENCY", "DVT_RED_FLAG", "WOUND_RED_FLAG"]);
});

test("each calf or wound sign alone triggers high priority including the fever boundary", () => {
  for (const field of ["dvtCalfSwelling", "dvtCalfTenderness", "dvtCalfWarmth", "woundRednessSpreading",
    "woundDrainageOrOdor", "woundDehiscence", "feverOver383"]) {
    const result = assess({ ...normal, [field]: true });
    assert.equal(result.code, field.startsWith("dvt") ? "DVT_RED_FLAG" : "WOUND_RED_FLAG");
    assert.equal(result.severity, "HIGH");
  }
  assert.equal(assess({ ...normal, temperatureC: 38.3 }).code, "WOUND_RED_FLAG");
  assert.equal(assess({ ...normal, temperatureC: 38.2 }).severity, "LOW");
});

test("medication reminders distinguish missed from not prescribed", () => {
  assert.equal(assess({ ...normal, anticoagulantTaken: "MISSED" }).severity, "WATCH");
  assert.match(assess({ ...normal, analgesicTaken: "MISSED" }).summary, /止痛药/);
  assert.equal(assess({ ...normal, anticoagulantTaken: "NOT_PRESCRIBED" }).code, "LOW");
});

test("photo validation rejects remote URLs, MIME spoofing, malformed and oversize input", () => {
  for (const woundPhotoDataUrl of ["https://example.test/a", "data:image/svg+xml;base64,AAAA",
    "data:image/png;base64,AAAA", "data:image/jpeg;base64,!!!", "data:image/webp;base64," + "A".repeat(350 * 1024)]) {
    assert.equal(safetyCheckinSchema.safeParse({ ...normal, woundPhotoDataUrl }).success, false);
  }
});
