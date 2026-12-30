import { Prisma } from "@prisma/client";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";

import { authRoleCookie } from "@/lib/auth";
import { resolveAuthMode } from "@/lib/env";
import { createLocalSession, localSessionCookie, localSessionMaxAgeSeconds, secretsEqual } from "@/lib/local-auth";
import {
  hashPassword,
  hashVerificationCode,
  openSupabaseRegistrationSchema,
  publicRegistrationSchema,
  registrationConfiguration,
} from "@/lib/registration-auth";
import { prisma } from "@/lib/prisma";
import { createSharedRateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

const completionsByIp = createSharedRateLimiter({ scope: "register:complete:ip", windowMs: 15 * 60 * 1000, max: 30 });
const completionsByEmail = createSharedRateLimiter({ scope: "register:complete:email", windowMs: 15 * 60 * 1000, max: 10 });

async function completeSupabaseOpenRegistration(request: Request) {
  const parsed = openSupabaseRegistrationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const missingConsent = parsed.error.issues.some((issue) => issue.path[0] === "acceptedTerms");
    const error = missingConsent
      ? "请阅读并同意相关协议，单独确认敏感健康信息处理。"
      : "请完整填写姓名与邮箱，密码须为 12–72 位并包含字母和数字。";
    return NextResponse.json({ error }, { status: 400 });
  }

  const requestHeaders = await headers();
  const client = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? requestHeaders.get("x-real-ip")
    ?? "unknown";
  if (!(await completionsByIp.check(client)).allowed || !(await completionsByEmail.check(parsed.data.email)).allowed) {
    return NextResponse.json({ error: "注册尝试过多，请稍后再试。" }, { status: 429 });
  }

  const userId = crypto.randomUUID();
  const acceptedIso = parsed.data.termsAcceptedAt.toISOString();

  try {
    await prisma.$transaction(async (transaction) => {
      const existing = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id::text AS id
        FROM auth.users
        WHERE lower(email) = ${parsed.data.email} AND deleted_at IS NULL
        LIMIT 1
      `);
      if (existing.length > 0) {
        throw new Error("DUPLICATE_EMAIL");
      }

      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO auth.users (
          instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
          confirmation_token, recovery_token, email_change_token_new, email_change,
          email_change_token_current, reauthentication_token,
          raw_app_meta_data, raw_user_meta_data,
          created_at, updated_at, is_sso_user, is_anonymous
        ) VALUES (
          '00000000-0000-0000-0000-000000000000'::uuid,
          ${userId}::uuid,
          'authenticated',
          'authenticated',
          ${parsed.data.email},
          extensions.crypt(${parsed.data.password}, extensions.gen_salt('bf', 10)),
          now(),
          '', '', '', '', '', '',
          '{"provider":"email","providers":["email"],"role":"family"}'::jsonb,
          jsonb_build_object(
            'sub', ${userId}::text,
            'email', ${parsed.data.email}::text,
            'name', ${parsed.data.name}::text,
            'termsVersion', ${parsed.data.termsVersion}::text,
            'termsAcceptedAt', ${acceptedIso}::text,
            'email_verified', true,
            'phone_verified', false
          ),
          now(), now(), false, false
        )
      `);

      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO auth.identities (
          provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
        ) VALUES (
          ${userId}::text,
          ${userId}::uuid,
          jsonb_build_object(
            'sub', ${userId}::text,
            'email', ${parsed.data.email}::text,
            'email_verified', true,
            'phone_verified', false
          ),
          'email',
          now(), now(), now()
        )
      `);

      await transaction.profile.create({
        data: { userId, role: "patient", name: parsed.data.name },
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_EMAIL") {
      return NextResponse.json({ error: "该邮箱已经注册，请直接登录。" }, { status: 409 });
    }
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "23505")) {
      return NextResponse.json({ error: "该邮箱已经注册，请直接登录。" }, { status: 409 });
    }
    throw error;
  }

  await completionsByEmail.reset(parsed.data.email);
  return NextResponse.json({ ok: true, role: "family", redirectTo: "/family/profile?setup=1" }, { status: 201 });
}

export async function POST(request: Request) {
  const authMode = resolveAuthMode();
  if (authMode === "supabase") {
    return completeSupabaseOpenRegistration(request);
  }
  if (authMode !== "local") {
    return NextResponse.json({ error: "当前认证模式不支持邮箱注册。" }, { status: 404 });
  }
  const config = registrationConfiguration();
  if (!config.ready) return NextResponse.json({ error: "邮箱注册服务尚未配置完成。" }, { status: 503 });

  const parsed = publicRegistrationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const missingConsent = parsed.error.issues.some((issue) => issue.path[0] === "acceptedTerms");
    const error = missingConsent
      ? "请阅读并同意相关协议，单独确认敏感健康信息处理。"
      : "请完整填写资料，密码须为 12–72 位并包含字母和数字。";
    return NextResponse.json({ error }, { status: 400 });
  }
  const requestHeaders = await headers();
  const client = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? requestHeaders.get("x-real-ip")
    ?? "unknown";
  if (!(await completionsByIp.check(client)).allowed || !(await completionsByEmail.check(parsed.data.email)).allowed) {
    return NextResponse.json({ error: "注册尝试过多，请稍后再试。" }, { status: 429 });
  }

  const verification = await prisma.emailVerification.findFirst({
    where: {
      email: parsed.data.email,
      purpose: "REGISTRATION",
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!verification || verification.attempts >= 5) {
    return NextResponse.json({ error: "验证码无效或已过期，请重新获取。" }, { status: 400 });
  }

  const secret = process.env["LOCAL_AUTH_SESSION_SECRET"] ?? "";
  const suppliedHash = await hashVerificationCode(parsed.data.email, parsed.data.code, secret);
  if (!await secretsEqual(suppliedHash, verification.codeHash)) {
    await prisma.emailVerification.update({
      where: { id: verification.id },
      data: { attempts: { increment: 1 } },
    });
    return NextResponse.json({ error: "验证码不正确。" }, { status: 400 });
  }

  const duplicate = await prisma.authAccount.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (duplicate) return NextResponse.json({ error: "该邮箱已经注册，请直接登录。" }, { status: 409 });

  const passwordHash = await hashPassword(parsed.data.password);
  const account = await prisma.$transaction(async (transaction) => {
    const created = await transaction.authAccount.create({
      data: {
        email: parsed.data.email,
        passwordHash,
        role: "patient",
        verifiedAt: new Date(),
        termsVersion: parsed.data.termsVersion,
        termsAcceptedAt: parsed.data.termsAcceptedAt,
      },
    });
    await transaction.profile.create({
      data: { userId: created.id, role: "patient", name: parsed.data.name },
    });
    await transaction.emailVerification.update({
      where: { id: verification.id },
      data: { consumedAt: new Date() },
    });
    return created;
  });

  const token = await createLocalSession("family", secret, Date.now(), account.id);
  const cookieStore = await cookies();
  const options = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: localSessionMaxAgeSeconds,
  };
  cookieStore.set(localSessionCookie, token, options);
  cookieStore.set(authRoleCookie, "family", options);
  await completionsByEmail.reset(parsed.data.email);

  return NextResponse.json({ ok: true, role: "family", redirectTo: "/family/profile?setup=1" }, { status: 201 });
}
