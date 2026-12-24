import assert from "node:assert/strict";
import test from "node:test";
import { toDatetimeLocal } from "@/lib/appointment-time";
import { POST } from "./route";

test("datetime-local preserves local calendar fields across UTC midnight", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "Asia/Shanghai";
    const date = new Date("2026-12-31T16:05:00Z");
    assert.equal(toDatetimeLocal(date), "2027-01-01T00:05");
    assert.equal(new Date(toDatetimeLocal(date)).getTime(), date.getTime());
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("appointments allow five minutes of clock skew and validate contact numbers", async t => {
  const previous = process.env.APP_MODE;
  process.env.APP_MODE = "demo";
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  function submit(offset: number, patientPhone: string | null) {
    return POST(new Request("http://localhost/api/appointments", {
      method: "POST",
      body: JSON.stringify({
        patientName: "测试患者", patientPhone, description: "测试预约",
        expectedTime: new Date(now + offset).toISOString(),
      }),
    }));
  }
  try {
    assert.equal((await submit(-300001, "010-12345678")).status, 400);
    const accepted = await submit(-300000, " +86 010-12345678 ");
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).patientPhone, "+8601012345678");
    for (const phone of ["123", "1234567890123456", "123abc4567", "123--4567"]) {
      assert.equal((await submit(60000, phone)).status, 400);
    }
    assert.equal((await submit(60000, null)).status, 200);
  } finally {
    if (previous === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = previous;
  }
});
