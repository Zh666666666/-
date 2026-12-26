import { NextResponse } from "next/server";
import { z } from "zod";

import { canAccessPatient } from "@/lib/access-control";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { handleDemoAlert } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { encodeNursingNotes } from "@/lib/rehab";
import { getDataAccessContext } from "@/lib/server-access";

const field = z.string().trim().min(1).max(2000);
const schema = z.object({
  confirmedAuthentic: z.literal(true),
  patientId: z.string().trim().min(1).max(128),
  action: z.enum(["REMOTE_GUIDANCE", "PERSONALIZED_ADVICE", "HOME_VISIT", "RESOLVE_ONLY"]),
  guidance: z.string().trim().min(1).max(4000),
  notes: field,
  assessment: z.object({
    subjective: field, objective: field, diagnosis: field, measures: field, evaluation: field,
  }),
  expectedTime: z.string().datetime().nullish(),
}).refine(body => body.action === "HOME_VISIT"
  ? body.expectedTime && Date.parse(body.expectedTime) > Date.now() && body.guidance.length <= 2000
  : body.expectedTime == null);

class AlertConflict extends Error {}

function result(status: 200 | 403 | 404 | 409) {
  if (status === 200) return NextResponse.json({ status: "RESOLVED" });
  const errors = {
    403: "无权处置此预警。",
    404: "未找到对应患者的预警。",
    409: "预警已处理或发生并发更新，请刷新后核对。",
  };
  return NextResponse.json({ error: errors[status] }, { status });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const access = await getDataAccessContext({ requireDemoLogin: true });
  if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (access.role !== "nurse") return result(403);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "请核实指导、评估及真实性确认。上门预约须选择未来时间，指导限 2000 字。" }, { status: 400 });
  }
  const { id } = await params;
  const { patientId, action, guidance, assessment, expectedTime, notes } = parsed.data;
  if (!canAccessPatient(access, patientId)) return result(403);
  const labels = {
    REMOTE_GUIDANCE: "立即远程指导", PERSONALIZED_ADVICE: "个性化康复建议",
    HOME_VISIT: "预约上门护理", RESOLVE_ONLY: "标记为已处理",
  };
  const record = {
    patientId, guidance,
    actionType: action === "PERSONALIZED_ADVICE" || action === "RESOLVE_ONLY" ? "REHAB_ADJUSTMENT" : action,
    notes: [
      `【${labels[action]}】${notes}`, "", "结构化护理评估",
      `S 主观资料：${assessment.subjective}`,
      `O 客观资料：${assessment.objective}`,
      `A 护理诊断：${assessment.diagnosis}`,
      `M 护理措施：${assessment.measures}`,
      `E 效果评价：${assessment.evaluation}`,
    ].join("\n"),
  } as const;
  if (isDemoMode()) return result(handleDemoAlert(id, { ...record, nextFollowUp: expectedTime }));

  try {
    const status = await prisma.$transaction(async tx => {
      const alert = await tx.alertLog.findFirst({
        where: { id, patientId, patient: { primaryNurseUserId: access.userId } },
        select: { status: true, patient: { select: { name: true } } },
      });
      if (!alert) return 404;
      if (alert.status === "RESOLVED") return 409;
      const author = await tx.profile.findUnique({ where: { userId: access.userId }, select: { name: true } });
      if (!author?.name.trim()) return 403;

      const nextFollowUp = expectedTime ? new Date(expectedTime) : null;
      await tx.nursingRecord.create({
        data: { ...record, nurseName: author.name, notes: encodeNursingNotes(record.notes, null), nextFollowUp },
      });
      if (nextFollowUp) {
        await tx.appointment.create({
          data: { patientId, patientName: alert.patient.name, expectedTime: nextFollowUp, description: guidance },
        });
      }
      const updated = await tx.alertLog.updateMany({
        where: { id, patientId, status: { not: "RESOLVED" } },
        data: { status: "RESOLVED", resolvedAt: new Date() },
      });
      if (updated.count !== 1) throw new AlertConflict();
      return 200;
    }, { isolationLevel: "Serializable" });
    return result(status);
  } catch (error) {
    if (error instanceof AlertConflict
      || (error instanceof Error && error.name === "DriverAdapterError" && error.message === "TransactionWriteConflict")
      || (typeof error === "object" && error !== null && "code" in error && error.code === "P2034")) {
      return result(409);
    }
    return NextResponse.json({ error: "处置未能完成，请刷新后核对。" }, { status: 500 });
  }
}
