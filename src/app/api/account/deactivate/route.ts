import { NextResponse } from "next/server";
import { z } from "zod";

import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { authRoleCookie } from "@/lib/auth";
import { isDemoMode, resolveAuthMode } from "@/lib/env";
import { localSessionCookie } from "@/lib/local-auth";
import { prisma } from "@/lib/prisma";
import { createSharedRateLimiter } from "@/lib/rate-limit";
import { verifyPassword } from "@/lib/registration-auth";
import { getDataAccessContext } from "@/lib/server-access";

const attempts = createSharedRateLimiter({ scope: "account:deactivate", windowMs: 15 * 60_000, max: 5 });
const schema = z.object({
  currentPassword: z.string().min(1).max(256),
  confirmation: z.literal("确认注销"),
});

function failure(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const access = await getDataAccessContext({ requireDemoLogin: true });
  if (!access) return failure(401, "请先登录。");
  if (isDemoMode()) return failure(400, "演示环境不支持注销账号。");
  if (resolveAuthMode() !== "local") return failure(400, "仅支持注销本地注册账号。");

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure(400, "请输入当前密码和“确认注销”。");
  const { userId, role } = access;
  if (!(await attempts.check(userId)).allowed) return failure(429, "尝试次数过多，请 15 分钟后重试。");

  const account = await prisma.authAccount.findUnique({ where: { id: userId } });
  if (!account) return failure(400, "仅支持注销本地注册账号。");
  const dbRole = role === "family" ? "patient" : "nurse";
  if (account.status !== "ACTIVE" || account.role !== dbRole ||
      !await verifyPassword(parsed.data.currentPassword, account.passwordHash)) {
    return failure(403, "当前密码不正确或账号不可用。");
  }

  const blocked = await prisma.$transaction(async tx => {
    if (role === "nurse" && await tx.patient.count({ where: { primaryNurseUserId: userId } })) {
      return failure(409, "仍有负责的患者，请先移交患者再注销账号。");
    }
    const disabled = await tx.authAccount.updateMany({
      where: { id: userId, role: dbRole, status: "ACTIVE", updatedAt: account.updatedAt },
      data: { status: "DISABLED" },
    });
    if (!disabled.count) return failure(409, "账号已发生变化，请重新登录后再试。");
    await tx.gatewayCredential.updateMany({
      where: { createdBy: userId, revokedAt: null }, data: { revokedAt: new Date() },
    });
    if (role === "family") {
      await tx.profile.updateMany({ where: { userId, role: "patient" }, data: { patientId: null } });
    }
    return null;
  }, { isolationLevel: "Serializable" });
  if (blocked) return blocked;

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(authRoleCookie);
  response.cookies.delete(localSessionCookie);
  return response;
}
