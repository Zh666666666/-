import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { reviewDemoCheckin } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { getDataAccessContext } from "@/lib/server-access";

export async function PATCH(_request: Request, context: { params: Promise<{ id: string }> }) {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const access = await getDataAccessContext({ requireDemoLogin: true });
  if (access?.role !== "nurse") return Response.json({ error: "仅限护士" }, { status: 403 });
  const { id } = await context.params;
  const row = isDemoMode() ? reviewDemoCheckin(id) : await prisma.$transaction(async tx => {
    const where = { id, patient: { primaryNurseUserId: access.userId } };
    await tx.clinicalCheckin.updateMany({
      where: { ...where, nurseReviewedAt: null }, data: { nurseReviewedAt: new Date() },
    });
    return tx.clinicalCheckin.findFirst({ where, select: { nurseReviewedAt: true } });
  });
  if (!row) return Response.json({ error: "未找到可访问的打卡" }, { status: 404 });
  return Response.json({ id, nurseReviewedAt: row.nurseReviewedAt });
}
