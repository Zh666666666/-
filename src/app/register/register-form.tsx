"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Mail, ShieldCheck, UserPlus } from "lucide-react";

import { LegalLinks } from "@/components/legal-links";
import { NewPassword, useResendCountdown } from "@/components/new-password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { writeCachedViewerRole } from "@/lib/viewer-role-cache";
import { AuthLayout, authButton } from "../login/login-form";

export function RegisterForm() {
  const router = useRouter();
  const openTrialMode = isSupabaseConfigured;
  const { countdown, startCountdown } = useResendCountdown();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [healthConsent, setHealthConsent] = useState(false);
  const [loading, setLoading] = useState<"code" | "register" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    setError(null);
    setMessage(null);
    setLoading("code");
    try {
      const response = await fetch("/api/auth/register/send-code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "验证码发送失败");
      setCodeSent(true);
      startCountdown();
      setMessage("验证码已发送，请检查邮箱。");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "验证码发送失败");
    } finally {
      setLoading(null);
    }
  }

  async function register(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setLoading("register");
    try {
      const payload = openTrialMode
        ? { name, email, password, acceptedTerms: acceptedTerms && healthConsent }
        : { name, email, code, password, acceptedTerms: acceptedTerms && healthConsent };
      const response = await fetch("/api/auth/register/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { error?: string; redirectTo?: string };
      if (!response.ok) throw new Error(data.error ?? "注册失败");
      if (openTrialMode && supabase) {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (signInError) throw new Error(signInError.message);
        const roleRes = await fetch("/api/auth/role", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "family" }),
        });
        if (!roleRes.ok) {
          const roleData = (await roleRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(roleData.error ?? "角色写入失败");
        }
      }
      writeCachedViewerRole("family");
      setMessage("注册成功，正在建立康复档案…");
      router.replace(data.redirectTo ?? "/family/profile?setup=1");
      router.refresh();
    } catch (registerError) {
      setError(registerError instanceof Error ? registerError.message : "注册失败");
    } finally {
      setLoading(null);
    }
  }

  return (
    <AuthLayout page="register">
      <header>
        <h1>{openTrialMode ? "注册家属账号" : "邮箱验证码注册"}</h1>
        <p className="mt-2 text-sm leading-5 text-[#636366]">
          {openTrialMode
            ? "当前为开放体验期，填写邮箱、姓名并设置密码即可立即创建家属端账号。"
            : "填写常用邮箱并接收验证码，无需邀请码即可创建家属账号。"}
        </p>
      </header>

      <form className="mt-5 space-y-4" onSubmit={register}>
        <Field label="邮箱">
          <Input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </Field>
        {!openTrialMode ? (
          <>
            <p className="text-xs leading-5 text-[#636366]">验证码 10 分钟有效，未收到请检查垃圾箱。</p>
            <Button
              type="button"
              variant="outline"
              className={authButton.secondary}
              onClick={sendCode}
              disabled={loading !== null || countdown > 0 || !email}
            >
              {loading === "code" ? (
                <span
                  aria-hidden="true"
                  className="size-4 animate-spin rounded-full border-2 border-blue-200 border-t-[#007AFF]"
                />
              ) : (
                <Mail className="size-4" />
              )}
              {loading === "code"
                ? "正在发送…"
                : countdown > 0
                  ? `${countdown} 秒后可重发`
                  : codeSent
                    ? "重新发送验证码"
                    : "发送邮箱验证码"}
            </Button>
          </>
        ) : null}

        {(openTrialMode || codeSent) ? (
          <div className="veil grid gap-4 border-t border-[#E5E5EA] pt-4">
            <p className="text-sm font-semibold text-[#0068D9]">完善资料</p>
            {!openTrialMode ? (
              <Field label="验证码">
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                  required
                  className="tabular tracking-[0.4em]"
                />
              </Field>
            ) : null}
            <Field label="姓名">
              <Input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
            </Field>
            <NewPassword label="设置密码" value={password} onChange={setPassword} />
            <div className="space-y-2 text-[0.8125rem] leading-5">
              <LegalLinks newTab />
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[#007AFF]" required
                  checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} />
                我已阅读并同意上述用户协议、隐私政策与医疗免责声明。
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[#007AFF]" required
                  checked={healthConsent} onChange={(event) => setHealthConsent(event.target.checked)} />
                我单独同意平台为康复监测和护理随访处理手术资料、训练记录、疼痛评分等敏感健康信息。代填时，我已取得患者授权。
              </label>
            </div>
          </div>
        ) : null}

        {message ? (
          <p className="flex items-center gap-2 text-[13px] leading-5 text-[#636366]">
            <CheckCircle2 className="size-4 shrink-0" />
            {message}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-[rgba(176,67,56,0.20)] bg-[var(--destructive-soft)] px-3.5 py-2.5 text-[0.8125rem] font-medium leading-5 text-[var(--destructive)]"
          >
            {error}
          </p>
        ) : null}

        <Button
          type="submit"
          size="lg"
          className={authButton.primary}
          disabled={(!openTrialMode && !codeSent) || !acceptedTerms || !healthConsent || loading !== null}
        >
          {loading === "register" ? (
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-white/25 border-t-white"
            />
          ) : (
            <UserPlus className="size-4" />
          )}
          {loading === "register" ? "正在创建账号…" : openTrialMode ? "立即注册并进入系统" : "验证并注册"}
        </Button>
      </form>

      <p className="mt-5 flex items-center justify-center gap-2 border-t border-[#E5E5EA] pt-4 text-center text-[0.75rem] text-[var(--subtle-foreground)]">
        <ShieldCheck className="size-3.5 shrink-0" />
        请按医嘱使用平台记录康复数据
      </p>
    </AuthLayout>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[0.8125rem] font-medium text-[#4d5c53]">{label}</span>
      {children}
    </label>
  );
}
