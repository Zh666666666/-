import assert from "node:assert/strict";
import test from "node:test";

import { POST } from "./route";

test("manual records retain explicit zero scores and activity values", async () => {
  const previous = process.env.APP_MODE;
  process.env.APP_MODE = "demo";
  try {
    const response = await POST(new Request("http://localhost/api/knee-records", {
      method: "POST",
      body: JSON.stringify({
        patientId: "demo-patient-1", source: "MANUAL", flexionAngle: 90, extensionAngle: 0,
        activityDuration: 0, activityFrequency: 0, painScore: 0, signalStrength: 0,
      }),
    }));
    assert.equal(response.status, 200);
    const { record } = await response.json();
    assert.equal(record.source, "MANUAL");
    assert.equal(record.activityFrequency, 0);
    assert.equal(record.activityDuration, 0);
    assert.equal(record.painScore, 0);
    assert.equal(record.signalStrength, 0);
  } finally {
    if (previous === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = previous;
  }
});

test("manual observations cannot silently turn unknown values into zero", async () => {
  const previous = process.env.APP_MODE;
  process.env.APP_MODE = "production";
  try {
    const fields = { flexionAngle: 90, extensionAngle: 0, activityDuration: 5, activityFrequency: 2, painScore: 0 };
    for (const field of Object.keys(fields)) {
      for (const value of [undefined, null, false, "  ", []]) {
        const response = await POST(new Request("https://care.example/api/knee-records", {
          method: "POST", body: JSON.stringify({ patientId: "sim", ...fields, [field]: value }),
        }));
        assert.equal(response.status, 400, field + ": " + String(value));
      }
    }
  } finally {
    if (previous === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = previous;
  }
});

test("rejects browser claims that a generic knee record came from hardware", async () => {
  const previousMode = process.env.APP_MODE;
  process.env.APP_MODE = "production";
  try {
    const response = await POST(new Request("https://care.example/api/knee-records", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        patientId: "patient-1",
        flexionAngle: 90,
        activityFrequency: 5,
        activityDuration: 10,
        source: "HARDWARE",
      }),
    }));
    assert.equal(response.status, 403);
  } finally {
    if (previousMode === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = previousMode;
  }
});
