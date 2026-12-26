import assert from "node:assert/strict";
import test from "node:test";
import { asUser, configureTestEnvironment } from "../patient-access/test-support";

configureTestEnvironment();

test("account export and deactivation enforce identity, patient scope and password", async t => {
  const { hashPassword, canResetAccount } = await import("@/lib/registration-auth");
  const { authRoleCookie } = await import("@/lib/auth");
  const { localSessionCookie } = await import("@/lib/local-auth");
  const { cookies } = await import("next/headers");
  const password = "Synthetic-test-123";
  const account = {
    id: "u", role: "patient", status: "ACTIVE", updatedAt: new Date(0),
    email: "u@example.test", termsVersion: "v1", termsAcceptedAt: new Date(0),
    passwordHash: await hashPassword(password), codeHash: "private-code", tokenHash: "private-token",
  };
  const profile = { userId: "u", patientId: "p" };
  const writes: unknown[] = [];
  let attempts = 0;
  function scoped({ where }: { where: unknown }) {
    assert.deepEqual(where, { patientId: { in: ["p"] } });
    return [];
  }
  const db = {
    $executeRaw: async () => 0,
    $queryRaw: async (sql: { text: string; values: unknown[] }) => {
      if (sql.text.includes("sensor_sessions")) {
        assert.deepEqual(sql.values, ["p"]);
        return [{ point: { id: "training:s", patientId: "p", recordedAt: new Date(0).toISOString(), tokenHash: "private-token" } }];
      }
      return [{ count: ++attempts, resetAt: new Date() }];
    },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db),
    authAccount: {
      findUnique: async () => account,
      updateMany: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        assert.equal(where.id, "u");
        writes.push(data);
        account.status = data.status;
        return { count: 1 };
      },
    },
    profile: {
      findUnique: async () => profile,
      updateMany: async (args: unknown) => writes.push(args),
    },
    patient: {
      findMany: async ({ where }: { where: { id?: unknown } }) => {
        if (where.id) assert.deepEqual(where.id, { in: ["p"] });
        return [{ id: "p" }];
      },
      count: async ({ where }: { where: unknown }) => {
        assert.deepEqual(where, { primaryNurseUserId: "u" });
        return 1;
      },
    },
    kneeDataRecord: { findMany: scoped },
    nursingRecord: { findMany: scoped },
    appointment: { findMany: scoped },
    gatewayCredential: {
      updateMany: async ({ where, data }: { where: unknown; data: { revokedAt: Date } }) => {
        assert.ok(data.revokedAt instanceof Date);
        writes.push(where);
      },
    },
  };
  Object.assign(globalThis, { prisma: db });
  const { GET } = await import("./export/route");
  const { POST } = await import("./deactivate/route");
  const submit = (currentPassword = password, confirmation: string | null = "确认注销") =>
    POST(new Request("http://localhost/api/account/deactivate", {
      method: "POST", body: JSON.stringify({ currentPassword, confirmation: confirmation ?? undefined }),
    }));

  await t.test("anonymous requests fail even in demo, demo family sees one patient", async () => {
    await asUser("family", "u", async () => {
      const store = await cookies();
      store.delete(localSessionCookie);
      assert.equal((await GET()).status, 401);
      assert.equal((await submit()).status, 401);
      process.env.APP_MODE = "demo";
      try {
        assert.equal((await GET()).status, 401);
        assert.equal((await submit()).status, 401);
        store.set(authRoleCookie, "family");
        const data = await (await GET()).json();
        assert.equal(data.mode, "demo");
        assert.equal(data.patients.length, 1);
        assert.ok(data.appointments.length);
        for (const row of [...data.records, ...data.nursingRecords, ...data.appointments]) {
          assert.equal(row.patientId, data.profile.patientId);
        }
        assert.equal((await submit()).status, 400);
      } finally {
        process.env.APP_MODE = "production";
      }
    });
  });

  await t.test("download includes consent and excludes hashes", async () => {
    const response = await asUser("family", "u", GET);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("content-disposition")!, /attachment/);
    const body = await response.text();
    assert.doesNotMatch(body, /passwordHash|codeHash|tokenHash|private-code|private-token/);
    assert.ok(!body.includes(account.passwordHash));
    const data = JSON.parse(body);
    assert.equal(data.schemaVersion, "tka-personal-data-export/v1");
    assert.equal(data.account.termsVersion, "v1");
    assert.equal(data.account.termsAcceptedAt, new Date(0).toISOString());
    assert.deepEqual(data.patients, [{ id: "p" }]);
    assert.equal(data.records[0].id, "training:s");
  });

  await t.test("confirmation, password, rate limit and nurse handoff guard mutations", async () => {
    assert.equal((await asUser("family", "u", () => submit(password, null))).status, 400);
    assert.equal((await asUser("family", "u", () => submit("wrong"))).status, 403);
    account.role = "nurse";
    assert.equal((await asUser("nurse", "u", submit)).status, 409);
    attempts = 5;
    assert.equal((await asUser("nurse", "u", submit)).status, 429);
    attempts = 0;
    assert.deepEqual(writes, []);
  });

  await t.test("deactivation revokes credentials, unlinks family and invalidates sessions", async () => {
    account.role = "patient";
    const response = await asUser("family", "u", submit);
    assert.equal(response.status, 200);
    for (const name of [authRoleCookie, localSessionCookie]) {
      assert.equal(response.cookies.get(name)?.expires?.valueOf(), 0);
    }
    assert.deepEqual(writes, [
      { status: "DISABLED" },
      { createdBy: "u", revokedAt: null },
      { where: { userId: "u", role: "patient" }, data: { patientId: null } },
    ]);
    assert.equal(canResetAccount(account.status), false);
    assert.equal((await asUser("family", "u", GET)).status, 401);
  });
});
