import assert from "node:assert/strict";
import test from "node:test";
import { toDatetimeLocal } from "@/lib/appointment-time";
import { asUser, configureTestEnvironment } from "../patient-access/test-support";

configureTestEnvironment();
const unexpected = async (): Promise<unknown> => { throw new Error("Unexpected database call"); };
const prisma = {
  authAccount: { findUnique: unexpected },
  profile: { findUnique: unexpected },
  patient: { findMany: unexpected },
  appointment: { update: unexpected, findFirst: unexpected },
};
Object.assign(globalThis, { prisma });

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
  const { POST } = await import("./route");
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

test("appointment PATCH enforces role, patient ownership and pending status on the write", async t => {
  const { PATCH } = await import("./[id]/route");
  let role: "family" | "nurse" = "family";
  let linked: string | null = "patient-a";
  t.mock.method(prisma.authAccount, "findUnique", async () => ({
    role: role === "family" ? "patient" : "nurse", status: "ACTIVE", updatedAt: new Date(0),
  }));
  t.mock.method(prisma.profile, "findUnique", async () => ({ userId: "user-a", patientId: linked, name: "护士甲" }));
  t.mock.method(prisma.patient, "findMany", async () => [{ id: "patient-a" }]);

  const pending = new Set(["own", "confirm", "reject", "other"]);
  function visible(where: { id: string; patientId: { in: string[] } }) {
    return where.patientId.in.includes(where.id === "other" ? "patient-b" : "patient-a");
  }
  type Scope = Parameters<typeof visible>[0] & { status: string; patient: unknown };
  t.mock.method(prisma.appointment, "findFirst", async ({ where }: { where: Scope }) => visible(where) ? { id: where.id } : null);
  const write = t.mock.method(prisma.appointment, "update", async ({ where, data }: { where: Scope; data: { nurseName?: string } }) => {
    assert.equal(where.status, "PENDING");
    if (role === "family") {
      assert.deepEqual(where.patient, { profiles: { some: { userId: "user-a" } } });
      assert.deepEqual(data, { status: "CANCELLED" });
    } else {
      assert.deepEqual(where.patient, { primaryNurseUserId: "user-a" });
      assert.equal(data.nurseName, "护士甲");
    }
    if (!visible(where) || !pending.delete(where.id)) throw Object.assign(new Error(), { code: "P2025" });
    return { id: where.id, ...data, expectedTime: new Date(), createdAt: new Date(), updatedAt: new Date() };
  });
  function patch(id: string, status: string, extra = {}) {
    return asUser(role, "user-a", () => PATCH(new Request("http://localhost/api/appointments/" + id, {
      method: "PATCH", body: JSON.stringify({ status, ...extra }),
    }), { params: Promise.resolve({ id }) }));
  }
  for (const status of ["CONFIRMED", "REJECTED"]) assert.equal((await patch("own", status)).status, 403);
  assert.equal((await patch("own", "PENDING")).status, 400);
  assert.equal((await patch("own", "CANCELLED", { responseNote: "伪造回复" })).status, 403);
  assert.equal(write.mock.callCount(), 0);
  assert.equal((await patch("other", "CANCELLED")).status, 404);
  linked = null;
  assert.equal((await patch("own", "CANCELLED")).status, 404);
  linked = "patient-a";
  const cancelled = await patch("own", "CANCELLED");
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).status, "CANCELLED");
  assert.equal((await patch("own", "CANCELLED")).status, 409);
  role = "nurse";
  assert.equal((await patch("confirm", "CANCELLED")).status, 403);
  assert.equal((await patch("own", "CONFIRMED")).status, 409);
  assert.equal((await patch("other", "CONFIRMED")).status, 404);
  assert.equal((await patch("confirm", "CONFIRMED")).status, 200);
  assert.equal((await patch("reject", "REJECTED")).status, 200);
  assert.equal((await patch("reject", "CONFIRMED")).status, 409);
  role = "family";
  for (const id of ["confirm", "reject"]) assert.equal((await patch(id, "CANCELLED")).status, 409);
  assert.deepEqual([...pending], ["other"]);
});

test("demo cancellation requires login and the linked patient", async () => {
  const { PATCH } = await import("./[id]/route");
  const { addDemoAppointment } = await import("@/lib/demo-store");
  const { cookies } = await import("next/headers");
  const { authRoleCookie } = await import("@/lib/auth");
  const previous = process.env.APP_MODE;
  process.env.APP_MODE = "demo";
  try {
    const input = { patientName: "测试患者", description: "测试", expectedTime: new Date().toISOString() };
    const own = addDemoAppointment(input);
    const other = addDemoAppointment({ ...input, patientId: "other" });
    function cancel(id: string, login = true) {
      return asUser("family", "user-a", async () => {
        if (login) (await cookies()).set(authRoleCookie, "family");
        return PATCH(new Request("http://localhost/api/appointments/" + id, {
          method: "PATCH", body: JSON.stringify({ status: "CANCELLED" }),
        }), { params: Promise.resolve({ id }) });
      });
    }
    assert.equal((await cancel(own.id, false)).status, 401);
    assert.equal((await cancel(other.id)).status, 404);
    assert.equal(other.status, "PENDING");
    assert.equal((await cancel(own.id)).status, 200);
    assert.equal(own.status, "CANCELLED");
    assert.equal((await cancel(own.id)).status, 409);
  } finally {
    process.env.APP_MODE = previous;
  }
});
