import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { accessiblePatientIds } from "../src/lib/access-control";
import { dashboardHistoryQuery, dashboardReportsQuery } from "../src/lib/dashboard-reports";
import { calculateRehabMetrics, evidencePairs } from "../src/lib/rehab-metrics";
import { calibration, epoch, motion } from "./synthetic-motion";
import { matchesAnalysisSession } from "../src/lib/ai-evidence";

test("30 minutes of paired motion survive reordered retries without inflating activity", () => {
  const frames = motion(20, 450);
  const evaluate = (samples: typeof frames) => calculateRehabMetrics({
    samples, calibration, clinicalRecords: [], now: new Date(epoch + 1_800_010),
  });
  const baseline = evaluate(frames);
  assert.equal(baseline.training.repetitions, 450);
  assert.equal(baseline.dataQuality.synchronizedPairs, 36001);
  const replay = [...frames.slice(0, 8000), ...frames].reverse();
  const recovered = evaluate(replay);
  assert.deepEqual(recovered.training, baseline.training);
  assert.deepEqual(recovered.rom, baseline.rom);
  assert.deepEqual(recovered.dataQuality, baseline.dataQuality);
  assert.deepEqual(evidencePairs(replay), evidencePairs(frames));
  const recent = evaluate(frames.slice(-2000));
  assert.ok(recent.training.repetitions! < baseline.training.repetitions!);
});

test("dashboard retains two reports per authorized patient under skewed activity", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(await readFile("prisma/migrations/20260427040000_add_ai_analyses/migration.sql", "utf8"));
  await db.exec(`
    ALTER TABLE ai_analyses ADD COLUMN session_id text;
    CREATE TABLE patients (id text PRIMARY KEY);
    INSERT INTO patients SELECT 'p'||i FROM generate_series(1,20) i;
    INSERT INTO ai_analyses (id, patient_id, patient_name, session_id, flexion_angle,
      activity_frequency,activity_duration,provider,report,recommendation,created_at)
    SELECT id||':'||i,id,id,'training-'||i,90,1,1,'local','test','test',
      timestamp '2026-01-01' + i * interval '1 second'
    FROM patients CROSS JOIN LATERAL generate_series(1,CASE WHEN id='p1' THEN 100 ELSE 3 END) i;
  `);
  async function load(ids: string[]) {
    const query = dashboardReportsQuery(accessiblePatientIds({
      role: "nurse", userId: "synthetic", managedPatientIds: ids, patientId: null, unrestricted: false,
    }));
    return (await db.query<{patientId:string; sessionId:string; createdAt:Date}>(query.text, query.values)).rows;
  }
  const groups = Array.from({ length: 4 }, (_, n) => Array.from({length:5}, (_, i) => "p"+(5*n+i+1)));
  await Promise.all(groups.map(async ids => {
    const rows = await load(ids);
    assert.equal(rows.length, 10);
    for (const id of ids) {
      const latest = rows.filter(row => row.patientId === id);
      assert.equal(latest.length, 2);
      assert.ok(latest[0].createdAt > latest[1].createdAt);
      assert.ok(matchesAnalysisSession(latest[0], id, id === "p1" ? "training-100" : "training-3"));
    }
  }));
  assert.deepEqual(await load([]), []);
  assert.equal((await load(["p2"])).length, 2);
});

test("dashboard reads only scoped, completed and retained session points", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE patients (id text PRIMARY KEY);
    INSERT INTO patients VALUES ('a'), ('b');
    CREATE TABLE sensor_sessions (id text, patient_id text, status text, source text, started_at timestamp, summary jsonb);
    INSERT INTO sensor_sessions
    SELECT k, owner, status, source, now() - age * interval '1 day',
           jsonb_build_object('historyPoint',jsonb_build_object('id','training:'||k,'patientId',p))
    FROM (VALUES ('1','a','a','COMPLETED','HARDWARE',0), ('2','b','b','COMPLETED','HARDWARE',1),
      ('3','a','b','COMPLETED','HARDWARE',0), ('4','a','a','ABORTED','HARDWARE',0),
      ('5','a','a','COMPLETED','DEMO',0), ('6','a','a','COMPLETED','HARDWARE',16))
    AS x(k,owner,p,status,source,age);
  `);
  async function history(ids?: string[]) {
    const query = dashboardHistoryQuery(ids);
    return (await db.query<{point:{id:string}}>(query.text, query.values)).rows.map(r => r.point.id).sort();
  }
  assert.deepEqual(await history(), ["training:1", "training:2"]);
  assert.deepEqual(await history(["a"]), ["training:1"]);
  assert.deepEqual(await history(["b"]), ["training:2"]);
  assert.deepEqual(await history([]), []);
});
