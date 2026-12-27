import { ClinicalCheckinKind, type ClinicalCheckin } from "@prisma/client";
import { z } from "zod";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { canAccessPatient } from "@/lib/access-control";
import { evaluateSafetyCheckin, flagLabels, safetyCheckinSchema } from "@/lib/clinical-safety";
import { getDemoProfile, listDemoCheckins, saveDemoCheckin } from "@/lib/demo-store";
import { evaluateKoosJr, koosJrPayloadSchema } from "@/lib/koos-jr";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { currentTcmProtocol, loadTcmState } from "@/lib/tcm-data";
import { tcmCheckinPayloadSchema, tcmNames } from "@/lib/tcm-protocol";
import { rehabPrescriptionPayloadSchema } from "@/lib/rehab-coach";
import { getDataAccessContext, requestCanAccessPatient } from "@/lib/server-access";

const patientId = z.string().trim().min(1).max(128);
const query = z.strictObject({
  patientId,
  kind: z.enum(ClinicalCheckinKind).default("SAFETY_CHECKIN"),
  view: z.literal("protocol").optional(),
  limit: z.coerce.number().int().min(1).max(30).default(7),
});
const input = z.discriminatedUnion("kind", [
  z.strictObject({ patientId, kind: z.literal("TCM_CHECKIN"), payload: tcmCheckinPayloadSchema }),
  z.strictObject({ patientId, kind: z.literal("REHAB_PRESCRIPTION"), payload: rehabPrescriptionPayloadSchema }),
  z.strictObject({ patientId, kind: z.literal("SAFETY_CHECKIN"), payload: safetyCheckinSchema }),
  z.strictObject({ patientId, kind: z.literal("KOOS_JR"), payload: koosJrPayloadSchema }),
]);
const maxBytes = 512 * 1024;

function serialize(row: ClinicalCheckin) {
  return {
    ...row, recordedAt: row.recordedAt.toISOString(), createdAt: row.createdAt.toISOString(),
    nurseReviewedAt: row.nurseReviewedAt?.toISOString() ?? null,
  };
}

async function denied(request: Request, id: string, write = false) {
  if (isDemoMode()) {
    const access = await getDataAccessContext({ requireDemoLogin: true });
    if (!access) return Response.json({ error: "请先登录" }, { status: 401 });
    if (access.role === "family" && getDemoProfile("family")?.patientId !== id) {
      return Response.json({ error: "无权访问该患者" }, { status: 403 });
    }
  }
  if (!await requestCanAccessPatient(request, id, write)) {
    return Response.json({ error: "无权访问该患者" }, { status: 403 });
  }
}

export async function GET(request: Request) {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return Response.json({ error: "查询参数无效" }, { status: 400 });
  const { patientId, kind, limit } = parsed.data;
  const blocked = await denied(request, patientId);
  if (blocked) return blocked;
  if (parsed.data.view) {
    if (kind !== "TCM_CHECKIN") return Response.json({ error: "查询类型无效" }, { status: 400 });
    const state = await loadTcmState(patientId);
    return state ? Response.json(state, { headers: { "Cache-Control": "private, no-store" } })
      : Response.json({ error: "患者不存在" }, { status: 404 });
  }
  const rows = isDemoMode() ? listDemoCheckins(patientId, kind, limit)
    : (await prisma.clinicalCheckin.findMany({
      where: { patientId, kind }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }], take: limit,
    })).map(serialize);
  return Response.json(rows, { headers: { "Cache-Control": "private, no-store" } });
}

async function readBody(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBytes) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

export async function POST(request: Request) {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const body = await readBody(request).catch(() => null);
  if (body === undefined) return Response.json({ error: "请求超过 512 KB" }, { status: 413 });
  const parsed = input.safeParse(body);
  if (!parsed.success) return Response.json({ error: "请检查调护、处方、自评答案、快筛内容或照片格式" }, { status: 400 });
  if (parsed.data.kind === "REHAB_PRESCRIPTION") {
    const access = await getDataAccessContext({ requireDemoLogin: true });
    if (!access) return Response.json({ error: "请先登录" }, { status: 401 });
    if (access.role !== "nurse" || !canAccessPatient(access, parsed.data.patientId)) {
      return Response.json({ error: "仅负责该患者的护士可下发处方" }, { status: 403 });
    }
    const data = { ...parsed.data, summary: "护士下发康复处方", riskLevel: "LOW" as const, score: null };
    const now = new Date().toISOString();
    const row = isDemoMode()
      ? saveDemoCheckin({ ...data, id: crypto.randomUUID(), recordedAt: now, createdAt: now, nurseReviewedAt: null }, null)
      : serialize(await prisma.clinicalCheckin.create({ data }));
    return row ? Response.json(row) : Response.json({ error: "患者不存在" }, { status: 404 });
  }

  const blocked = await denied(request, parsed.data.patientId, parsed.data.kind !== "TCM_CHECKIN");
  if (blocked) return blocked;
  if (parsed.data.kind === "TCM_CHECKIN") {
    const { patientId, payload, kind } = parsed.data;
    const done = payload.action === "COMPLETED";
    const data = { patientId, payload, kind, riskLevel: "LOW" as const, score: null,
      summary: (done ? "已完成" : "已收藏") + tcmNames[payload.itemId] };
    const missing = () => Response.json({ error: "患者不存在" }, { status: 404 });
    const save = async (tx?: import("@prisma/client").Prisma.TransactionClient) => {
      if (done) {
        const protocol = await currentTcmProtocol(patientId, tx);
        if (!protocol) return missing();
        const target = protocol.modules[payload.itemId];
        if (target.status === "LOCKED_CONTRAINDICATED") {
          return Response.json({ code: "TCM_CONTRAINDICATED", error: target.lockReason }, { status: 409 });
        }
      }
      if (tx) return Response.json(serialize(await tx.clinicalCheckin.create({ data })));
      const now = new Date().toISOString();
      const row = saveDemoCheckin({ ...data, id: crypto.randomUUID(), recordedAt: now, createdAt: now, nurseReviewedAt: null }, null);
      return row ? Response.json(row) : missing();
    };
    return isDemoMode() ? save() : prisma.$transaction(tx => save(tx));
  }
  if (parsed.data.kind === "KOOS_JR") {
    const { patientId, kind, payload } = parsed.data;
    const previous = isDemoMode() ? listDemoCheckins(patientId, kind, 1)[0]
      : await prisma.clinicalCheckin.findFirst({
        where: { patientId, kind }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }], select: { score: true },
      });
    const result = evaluateKoosJr(payload, previous?.score);
    const data = { ...parsed.data, score: result.intervalScore, summary: result.summary, riskLevel: result.riskLevel };
    const now = new Date().toISOString();
    const row = isDemoMode()
      ? saveDemoCheckin({ ...data, id: crypto.randomUUID(), recordedAt: now, createdAt: now, nurseReviewedAt: null }, null)
      : serialize(await prisma.clinicalCheckin.create({ data }));
    if (!row) return Response.json({ error: "患者不存在" }, { status: 404 });
    return Response.json({ ...row, ...result });
  }

  const { patientId, payload } = parsed.data;
  const { severity, flags, riskLevel, summary, code } = evaluateSafetyCheckin(payload);
  const data = { ...parsed.data, riskLevel, summary };
  const alert = severity === "CRITICAL" || severity === "HIGH" ? {
    patientId, type: "PAIN_HIGH" as const, severity, metric: code,
    title: flags.map(flag => flagLabels[flag]).join("、"), message: summary,
  } as const : null;

  if (isDemoMode()) {
    const now = new Date().toISOString();
    const row = saveDemoCheckin({
      ...data, id: crypto.randomUUID(), recordedAt: now, createdAt: now, nurseReviewedAt: null, score: null,
    }, alert && {
      ...alert, id: crypto.randomUUID(), status: "OPEN", createdAt: now, value: null, threshold: null,
    });
    if (!row) return Response.json({ error: "患者不存在" }, { status: 404 });
    return Response.json({ ...row, code, severity, flags });
  }

  const row = await prisma.$transaction(async tx => {
    const saved = await tx.clinicalCheckin.create({ data });
    if (alert) await tx.alertLog.create({ data: alert });
    return saved;
  });
  return Response.json({ ...serialize(row), code, severity, flags });
}
