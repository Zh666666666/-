import assert from "node:assert/strict";
import test from "node:test";

import { roleCanAccessApi } from "@/lib/request-security";
import { asUser, configureTestEnvironment } from "../patient-access/test-support";

configureTestEnvironment();
const path = "/api/alerts/a/handle";
const body = {
  patientId: "p", action: "HOME_VISIT", confirmedAuthentic: true, nurseName: "伪造署名",
  guidance: "测试指导", notes: "测试备注", expectedTime: new Date(Date.now() + 3600000).toISOString(),
  assessment: { subjective: "反馈", objective: "指标", diagnosis: "判断", measures: "措施", evaluation: "待评估" },
};

let transactions = 0;
const committed: string[] = [];
const db = {
  authAccount: {
    findUnique: async ({ where }: { where: { id: string } }) => where.id === "missing" ? null : {
      role: where.id === "family" ? "patient" : "nurse", status: "ACTIVE", updatedAt: new Date(0),
    },
  },
  patient: { findMany: async () => [{ id: "p" }] },
  profile: { findUnique: async () => ({ userId: "nurse", patientId: null }) },
  async $transaction(work: (tx: unknown) => Promise<number>, options: { isolationLevel: string }) {
    transactions++;
    assert.equal(options.isolationLevel, "Serializable");
    const staged: string[] = [];
    let id = "";
    const status = await work({
      profile: { findUnique: async ({ where }: { where: { userId: string } }) => {
        assert.equal(where.userId, "nurse");
        return { name: "当班护士" };
      } },
      alertLog: {
        findFirst: async ({ where }: { where: { id: string } }) => {
          id = where.id;
          assert.deepEqual(where, { id, patientId: "p", patient: { primaryNurseUserId: "nurse" } });
          if (id === "unknown") return null;
          return { status: committed.includes(id) ? "RESOLVED" : "OPEN", patient: { name: "患者" } };
        },
        updateMany: async ({ where, data }: { where: unknown; data: { status: string } }) => {
          assert.deepEqual(where, { id, patientId: "p", status: { not: "RESOLVED" } });
          assert.equal(data.status, "RESOLVED");
          if (id === "race") return { count: 0 };
          if (id === "conflict") throw Object.assign(new Error(), { code: "P2034" });
          staged.push(id);
          return { count: 1 };
        },
      },
      nursingRecord: { create: async ({ data }: { data: { nurseName: string; notes: string } }) => {
        assert.equal(data.nurseName, "当班护士");
        assert.match(data.notes, /E 效果评价：待评估/);
        staged.push("record");
      } },
      appointment: { create: async ({ data }: { data: { patientName: string; expectedTime: Date } }) => {
        assert.equal(data.patientName, "患者");
        assert.equal(data.expectedTime.toISOString(), body.expectedTime);
        if (id === "failure") throw new Error("appointment failed");
        staged.push("visit");
      } },
    });
    committed.push(...staged);
    return status;
  },
};
Object.assign(globalThis, { prisma: db });

async function submit(id: string, changes = {}, user = "nurse") {
  const { POST } = await import("./[id]/handle/route");
  return asUser(user === "family" ? "family" : "nurse", user, async () => {
    const response = await POST(new Request("http://localhost" + path, {
      method: "POST", body: JSON.stringify({ ...body, ...changes }),
    }), { params: Promise.resolve({ id }) });
    return response.status;
  });
}

test("alert handling requires an authenticated nurse and matching patient", async () => {
  assert.equal(roleCanAccessApi("family", path, "POST"), false);
  assert.equal(roleCanAccessApi("nurse", path, "POST"), true);
  assert.equal(await submit("a", {}, "missing"), 401);
  assert.equal(await submit("a", {}, "family"), 403);
  assert.equal(await submit("a", { patientId: "other" }), 403);
  assert.equal(await submit("unknown"), 404);
});

test("reject unconfirmed, blank or invalid visit data before writes", async () => {
  const before = transactions;
  for (const changes of [
    { confirmedAuthentic: undefined }, { confirmedAuthentic: false }, { guidance: " " },
    { assessment: { ...body.assessment, evaluation: " " } }, { expectedTime: null },
    { expectedTime: new Date(0).toISOString() }, { action: "REMOTE_GUIDANCE" },
  ]) assert.equal(await submit("invalid", changes), 400);
  assert.equal(transactions, before);
});

test("commit exactly once in a serializable transaction and reject replay", async () => {
  const before = transactions;
  const start = committed.length;
  assert.equal(await submit("a"), 200);
  assert.equal(transactions, before + 1);
  assert.equal(await submit("a"), 409);
  assert.deepEqual(committed.slice(start), ["record", "visit", "a"]);
  assert.equal(await submit("remote", { action: "REMOTE_GUIDANCE", expectedTime: null }), 200);
  assert.deepEqual(committed.slice(start + 3), ["record", "remote"]);
});

test("abort staged writes on failed appointment, lost update and serialization conflict", async () => {
  const before = [...committed];
  assert.equal(await submit("failure"), 500);
  assert.equal(await submit("race"), 409);
  assert.equal(await submit("conflict"), 409);
  assert.deepEqual(committed, before);
});
