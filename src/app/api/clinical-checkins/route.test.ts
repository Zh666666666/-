import assert from "node:assert/strict";
import test from "node:test";
import type { SafetyCheckinPayload } from "@/lib/clinical-safety";
import { asUser, configureTestEnvironment } from "../patient-access/test-support";

configureTestEnvironment();
const writes: unknown[] = [];
const prisma = {
  patient: { findMany: async () => [] as { id: string }[] },
  authAccount: { findUnique: async () => ({ role: "patient", status: "ACTIVE", updatedAt: new Date(0) }) },
  profile: { findUnique: async () => ({ patientId: "p1" }) },
  clinicalCheckin: { create: async ({ data }: { data: object }) => {
    writes.push(data);
    return { ...data, id: "r1", recordedAt: new Date(), createdAt: new Date() };
  } },
  alertLog: { create: async (args: unknown) => writes.push(args) },
  $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(prisma),
};
Object.assign(globalThis, { prisma });
const normal: SafetyCheckinPayload = {
  peChestPainOrDyspnea: false, dvtCalfSwelling: false, dvtCalfTenderness: false, dvtCalfWarmth: false,
  woundRednessSpreading: false, woundDrainageOrOdor: false, woundDehiscence: false, feverOver383: false,
  temperatureC: null, anticoagulantTaken: "TAKEN", anticoagulantName: null, painLocation: "NONE",
  painContext: "REST", woundPhotoDataUrl: null,
};
const url = "http://localhost/api/clinical-checkins";
const submit = (payload: unknown, patientId = "demo-patient-1") => new Request(url, {
  method: "POST", body: JSON.stringify({ patientId, kind: "SAFETY_CHECKIN", payload }),
});

test("reject extra fields, bad limits and oversized streamed bodies without Content-Length", async () => {
  const { POST, GET } = await import("./route");
  assert.equal((await POST(submit({ ...normal, riskLevel: "LOW" }))).status, 400);
  assert.equal((await POST(submit("中".repeat(180000)))).status, 413);
  assert.equal((await GET(new Request(url + "?patientId=p1&limit=0"))).status, 400);
});

test("production scopes patients and persists a single critical alert with the checkin", async () => {
  const { POST, GET } = await import("./route");
  await asUser("family", "user1", async () => {
    assert.equal((await GET(new Request(url + "?patientId=p2"))).status, 403);
    assert.equal((await POST(submit(normal, "p2"))).status, 403);
    assert.equal(writes.length, 0);
    const result = await POST(submit({ ...normal, peChestPainOrDyspnea: true, dvtCalfWarmth: true }, "p1"));
    assert.equal((await result.json()).severity, "CRITICAL");
    assert.equal(writes.length, 2);
    assert.match(JSON.stringify(writes[1]), /PE.*DVT/);
  });
});

test("production review filters on current nurse ownership and an unread timestamp at write time", async t => {
  const { PATCH } = await import("./[id]/route");
  t.mock.method(prisma.authAccount, "findUnique", async () => ({ role: "nurse", status: "ACTIVE", updatedAt: new Date(0) }));
  const where = { id: "c1", patient: { primaryNurseUserId: "n1" } };
  let checked = false;
  const transaction = {
    clinicalCheckin: {
      updateMany: async (args: { where: unknown }) => {
        assert.deepEqual(args.where, { ...where, nurseReviewedAt: null });
        checked = true;
        return { count: 0 };
      },
      findFirst: async (args: { where: unknown }) => {
        assert.deepEqual(args.where, where);
        return null;
      },
    },
  };
  t.mock.method(prisma, "$transaction", (run: (tx: unknown) => Promise<unknown>) => run(transaction));
  Object.assign(prisma, { patient: { findMany: async () => [] } });
  const response = await asUser("nurse", "n1", () =>
    PATCH(new Request(url, { method: "PATCH" }), { params: Promise.resolve({ id: "c1" }) }));
  assert.equal(response.status, 404);
  assert.ok(checked);
});

test("demo persists history and alerts, only nurses can review and first timestamp survives retry", async () => {
  const { POST, GET } = await import("./route");
  const { PATCH } = await import("./[id]/route");
  const { cookies } = await import("next/headers");
  const { getDemoDashboardData } = await import("@/lib/demo-store");
  process.env.APP_MODE = "demo";
  try {
    await asUser("family", "demo", async () => {
      const store = await cookies();
      assert.equal((await POST(submit(normal))).status, 401);
      store.set("tka-role", "family");
      assert.equal((await POST(submit(normal, "demo-patient-2"))).status, 403);
      const count = () => getDemoDashboardData().alerts.length;
      const before = count();
      await POST(submit(normal));
      assert.equal(count(), before);
      const row = await (await POST(submit({ ...normal, temperatureC: 38.3 }))).json();
      assert.equal(row.riskLevel, "HIGH");
      assert.equal(count(), before + 1);
      const history = await (await GET(new Request(url + "?patientId=demo-patient-1&kind=SAFETY_CHECKIN&limit=1"))).json();
      assert.equal(history.length, 1);
      assert.equal(history[0].id, row.id);
      const review = () => PATCH(new Request(url, { method: "PATCH" }), { params: Promise.resolve({ id: row.id }) });
      assert.equal((await review()).status, 403);
      store.set("tka-role", "nurse");
      const first = await (await review()).json();
      assert.ok(first.nurseReviewedAt);
      assert.deepEqual(await (await review()).json(), first);
    });
  } finally {
    process.env.APP_MODE = "production";
  }
});

const koos = (patientId: string, extra = {}) => new Request(url, {
  method: "POST", body: JSON.stringify({ patientId, kind: "KOOS_JR", payload: { answers: Array(7).fill(1), ...extra } }),
});

test("KOOS production rejects forged score and foreign patient, saves computed interval without safety alert", async () => {
  const { POST } = await import("./route");
  Object.assign(prisma.clinicalCheckin, { findFirst: async ({ where }: { where: unknown }) => {
    assert.deepEqual(where, { patientId: "p1", kind: "KOOS_JR" });
    return { score: 59.4 };
  } });
  await asUser("family", "user1", async () => {
    const before = writes.length;
    assert.equal((await POST(koos("p1", { score: 100 }))).status, 400);
    assert.equal((await POST(koos("p2"))).status, 403);
    const row = await (await POST(koos("p1"))).json();
    assert.equal(row.delta, 8.9);
    assert.equal(row.rawTotal, 7);
    assert.equal((writes.at(-1) as { score: number }).score, 68.3);
    assert.equal(writes.length, before + 1);
  });
});

test("生产处方写入按护士管辖范围授权", async t => {
  t.mock.method(prisma.patient, "findMany", async () => [{ id: "p1" }]);
  const { POST } = await import("./route");
  t.mock.method(prisma.authAccount, "findUnique", async () => ({ role: "nurse", status: "ACTIVE", updatedAt: new Date(0) }));
  await asUser("nurse", "n1", async () => {
    const send = (patientId: string) => POST(new Request(url, {
      method: "POST", body: JSON.stringify({ patientId, kind: "REHAB_PRESCRIPTION", payload: { stageOverride: "EARLY" } }),
    }));
    const before = writes.length;
    assert.equal((await send("p2")).status, 403);
    assert.equal((await send("p1")).status, 200);
    assert.equal(writes.length, before + 1);
    assert.deepEqual((writes.at(-1) as { payload: unknown }).payload, { stageOverride: "EARLY" });
  });
});

test("处方仅护士可写，家属可读本人最新处方", async () => {
  const { POST, GET } = await import("./route");
  const { cookies } = await import("next/headers");
  const prescription = (patientId: string) => new Request(url, {
    method: "POST", body: JSON.stringify({ patientId, kind: "REHAB_PRESCRIPTION", payload: { customTargetFlexion: 80 } }),
  });
  await asUser("family", "user1", async () => {
    assert.equal((await POST(prescription("p1"))).status, 403);
  });
  process.env.APP_MODE = "demo";
  try {
    await asUser("family", "demo", async () => {
      const store = await cookies();
      const latest = () => GET(new Request(url + "?kind=REHAB_PRESCRIPTION&patientId=demo-patient-1&limit=1"));
      store.set("tka-role", "family");
      assert.equal((await POST(prescription("demo-patient-1"))).status, 403);
      store.set("tka-role", "nurse");
      assert.equal((await POST(prescription("demo-patient-1"))).status, 200);
      assert.equal((await latest()).status, 200);
      store.set("tka-role", "family");
      assert.deepEqual((await (await latest()).json())[0].payload, { customTargetFlexion: 80 });
      assert.equal((await GET(new Request(url + "?kind=REHAB_PRESCRIPTION&patientId=demo-patient-2"))).status, 403);
    });
  } finally {
    process.env.APP_MODE = "production";
  }
});

const tcm = (patientId: string, itemId: string, action = "COMPLETED", extra = {}) => new Request(url, {
  method: "POST", body: JSON.stringify({ patientId, kind: "TCM_CHECKIN", payload: { itemId, action, ...extra } }),
});

test("TCM production rechecks latest safety and surgery before insert, never trusts client overrides", async () => {
  const { POST, GET } = await import("./route");
  let surgeryDate = new Date();
  let payload = normal;
  Object.assign(prisma.patient, { findUnique: async () => ({ surgeryDate, pastMedicalHistory: null }) });
  Object.assign(prisma, { kneeDataRecord: { findFirst: async () => null } });
  Object.assign(prisma.clinicalCheckin, { findFirst: async ({ where, orderBy }: { where: unknown; orderBy: unknown }) => {
    assert.deepEqual(where, { patientId: "p1", kind: "SAFETY_CHECKIN" });
    assert.deepEqual(orderBy, [{ recordedAt: "desc" }, { id: "desc" }]);
    return { payload, recordedAt: new Date() };
  } });
  await asUser("family", "user1", async () => {
    const before = writes.length;
    assert.equal((await POST(tcm("p2","daily_living"))).status, 403);
    assert.equal((await GET(new Request(url + "?kind=TCM_CHECKIN&view=protocol&patientId=p2"))).status, 403);
    assert.equal((await POST(tcm("p1","daily_living","COMPLETED",{ waterTempC: 38 }))).status, 400);
    assert.equal((await POST(tcm("p1","heat_fumigation","COMPLETED",{ surgeryDate: "2000-01-01" }))).status, 400);
    assert.equal((await POST(tcm("p1","heat_fumigation"))).status, 409);
    surgeryDate = new Date(0);
    assert.equal((await POST(tcm("p1","heat_fumigation"))).status, 200);
    payload = { ...normal, dvtCalfWarmth: true };
    for (const id of ["heat_fumigation", "acupoint_massage"]) {
      const response = await POST(tcm("p1",id));
      assert.equal(response.status, 409);
      const error = await response.json();
      assert.equal(error.code, "TCM_CONTRAINDICATED");
      assert.match(error.error, /血栓/);
    }
    assert.equal(writes.length, before + 1);
  });
});

test("TCM demo locks completions but retains bookmarks separately across role reads", async () => {
  const { POST, GET } = await import("./route");
  const { cookies } = await import("next/headers");
  process.env.APP_MODE = "demo";
  try {
    await asUser("family", "demo", async () => {
      const id = "demo-patient-1";
      const store = await cookies();
      assert.equal((await POST(tcm(id,"daily_living"))).status, 401);
      store.set("tka-role", "family");
      assert.equal((await POST(tcm("demo-patient-2","daily_living"))).status, 403);
      await POST(submit({ ...normal, woundDehiscence: true }));
      assert.equal((await POST(tcm(id,"acupoint_massage"))).status, 409);
      assert.equal((await POST(tcm(id,"acupoint_massage","BOOKMARKED"))).status, 200);
      await POST(submit(normal));
      assert.equal((await POST(tcm(id,"daily_living"))).status, 200);
      store.set("tka-role", "nurse");
      const query = url + "?kind=TCM_CHECKIN&patientId=" + id;
      const state = await (await GET(new Request(query + "&view=protocol"))).json();
      assert.deepEqual(state.bookmarks, ["acupoint_massage"]);
      assert.equal(state.completed[0].itemId, "daily_living");
      assert.equal((await (await GET(new Request(query))).json()).length, 2);
    });
  } finally {
    process.env.APP_MODE = "production";
  }
});

test("KOOS demo scopes and separates seeded history from safety checkins", async () => {
  const { POST, GET } = await import("./route");
  const { cookies } = await import("next/headers");
  process.env.APP_MODE = "demo";
  try {
    await asUser("family", "demo", async () => {
      const id = "demo-patient-1";
      assert.equal((await POST(koos(id))).status, 401);
      (await cookies()).set("tka-role", "family");
      assert.equal((await POST(koos("demo-patient-2"))).status, 403);
      const history = async () => (await GET(new Request(url + "?patientId=" + id + "&kind=KOOS_JR"))).json();
      assert.equal((await history()).length, 2);
      const row = await (await POST(koos(id))).json();
      assert.equal(row.delta, 8.9);
      assert.deepEqual((await history()).map((item: { score: number }) => item.score), [68.3, 59.4, 44.9]);
    });
  } finally {
    process.env.APP_MODE = "production";
  }
});
