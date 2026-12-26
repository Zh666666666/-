import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";

import { configureTestEnvironment } from "../app/api/patient-access/test-support";
import { dashboardAlerts } from "./demo-store";
import type { AlertItem } from "./rehab";

function alert(id: string, severity: AlertItem["severity"], status: AlertItem["status"], minute: number): AlertItem {
  return {
    id, patientId: "p", severity, status, type: "ROM_LOW", title: "", message: "",
    metric: null, value: null, threshold: null, createdAt: new Date(minute * 60000).toISOString(),
  };
}

const active = [
  alert("critical", "CRITICAL", "OPEN", 0),
  alert("high2", "HIGH", "ACKNOWLEDGED", 2),
  alert("high1", "HIGH", "OPEN", 1),
  alert("medium", "MEDIUM", "OPEN", 3),
  alert("low", "LOW", "OPEN", 4),
];
const resolved = Array.from({ length: 16 }, (_, i) => alert("done" + i, "LOW", "RESOLVED", 30 - i));
const expected = [...active, ...resolved.slice(0, 12)].map(row => row.id);

test("demo keeps older unresolved alerts ahead of the newest twelve resolved alerts", () => {
  const rows = dashboardAlerts([...resolved, ...active].reverse());
  assert.deepEqual(rows.map(row => row.id), expected);
});

test("dashboard scopes both queries and never limits unresolved alerts", async () => {
  configureTestEnvironment();
  const empty = { findMany: async () => [] };
  const prisma = {
    patient: empty, kneeDataRecord: empty, nursingRecord: empty, profile: empty, $queryRaw: async () => [],
    alertLog: {
      async findMany({ where, orderBy, take }: Prisma.AlertLogFindManyArgs) {
        assert.deepEqual(where?.patientId, { in: ["p"] });
        const done = where?.status === "RESOLVED";
        if (done) {
          assert.equal(take, 12);
          assert.deepEqual(orderBy, { createdAt: "desc" });
        } else {
          assert.deepEqual(where?.status, { not: "RESOLVED" });
          assert.equal(take, undefined);
          assert.deepEqual(orderBy, [{ severity: "desc" }, { createdAt: "desc" }]);
        }
        return (done ? resolved.slice(0, take) : active).map(row => ({ ...row, createdAt: new Date(row.createdAt) }));
      },
    },
  };
  Object.assign(globalThis, { prisma });
  const { getDashboardData } = await import("./data");
  assert.deepEqual((await getDashboardData("p")).alerts.map(row => row.id), expected);
});
