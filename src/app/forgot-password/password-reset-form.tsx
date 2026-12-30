"use client";

import { useState } from "react";
import { Mail, ShieldCheck } from "lucide-react";

import { NewPassword, useResendCountdown } from "@/components/new-password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isSupabaseConfigured } from "@/lib/supabase-config";
import { AuthLayout, authButton } from "../login/login-form";

export function PasswordResetForm() {
  const { countdown, startCountdown } = useResendCountdown();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true); setError(null); setMessage(null);
    try {
      const response = await fetch("/api/auth/password/send-code", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }),
      });
      const data = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(data.error ?? "验证码发送失败");
      setSent(true);
      startCountdown();
      setMessage(data.message ?? "验证码已发送，请检查邮箱。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "验证码发送失败");
    } finally { setBusy(false); }
  }

  async function reset(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(null); setMessage(null);
    try {
      const response = await fetch("/api/auth/password/reset", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, code, password }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "密码重置失败");
      setMessage("密码已重置，请返回登录。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "密码重置失败");
    } finally { setBusy(false); }
  }

  return (
    <AuthLayout page="reset">
      <span className="flex size-12 items-center justify-center rounded-full bg-[#EAF4FF] text-[#007AFF]">
        <ShieldCheck className="size-5" />
      </span>
      <h1 className="mt-4">重置密码</h1>
      <p className="mt-2 text-sm leading-5 text-[#636366]">
        家属和护士账号均可通过已绑定邮箱重置。
      </p>
      {isSupabaseConfigured ? (
        <div className="mt-4 rounded-2xl border border-[#007AFF]/20 bg-[#EDF6FF] px-4 py-3 text-xs leading-5 text-[#1D3B63]">
          当前处于开放体验期：若账号仍在登录状态，可直接前往「个人资料 → 账号安全（修改密码）」在线改密；若忘记密码无法登录，请联系护理团队管理员协助重置。
        </div>
      ) : null}

      <form className="mt-5 space-y-4" onSubmit={reset}>
        <label className="block">
          <span className="mb-1.5 block text-[0.8125rem] font-medium text-[#3A3A3C]">邮箱</span>
          <Input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <p className="text-xs leading-5 text-[#636366]">验证码 10 分钟有效，未收到请检查垃圾箱。</p>
        <Button type="button" variant="outline" className={authButton.secondary} onClick={send} disabled={busy || !email || countdown > 0}>
          {busy && !sent ? (
            <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-blue-200 border-t-[#007AFF]" />
          ) : (
            <Mail className="size-4" />
          )}
          {countdown > 0 ? `${countdown} 秒后可重发` : sent ? "重新发送验证码" : "发送验证码"}
        </Button>
        {sent ? (
          <div className="veil space-y-4 border-t border-[#E5E5EA] pt-4">
            <label className="block">
              <span className="mb-1.5 block text-[0.8125rem] font-medium text-[#3A3A3C]">验证码</span>
              <Input
                className="tabular tracking-[0.4em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                required
              />
            </label>
            <NewPassword label="新密码" value={password} onChange={setPassword} />
            <Button className={authButton.primary} size="lg" type="submit" disabled={busy}>
              {busy ? (
                <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-white/25 border-t-white" />
              ) : null}
              确认重置
            </Button>
          </div>
        ) : null}
        {message ? (
          <p className="text-[13px] leading-5 text-[#636366]">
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
      </form>
    </AuthLayout>
  );
}
