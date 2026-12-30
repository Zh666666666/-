"use client";

import Link from "next/link";
import { AccountLinks } from "@/components/legal-links";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowRight, ChevronLeft, Check, Eye, EyeOff, HeartPulse, ShieldCheck, UserPlus } from "lucide-react";

import { BrandLockup, RangeOfMotionDial } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { defaultPathForRole, type UserRole } from "@/lib/auth";
import { isLocalAuthConfigured } from "@/lib/local-auth-config";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { writeCachedViewerRole } from "@/lib/viewer-role-cache";

const roleOptions: Array<{ role: UserRole; title: string; description: string; icon: typeof HeartPulse }> = [
  { role: "family", title: "家属端", description: "今日照护 · 数据 · 预约", icon: HeartPulse },
  { role: "nurse", title: "护士端", description: "预警 · 指导 · 护理记录", icon: ShieldCheck },
];

export const authButton = {
  primary: "h-12 w-full bg-[#007AFF] text-white shadow-none hover:bg-[#0068D9] disabled:bg-[#EDEDF2] disabled:text-[#636366] disabled:opacity-100",
  secondary: "h-11 w-full border-transparent bg-[#EAF4FF] text-[#0068D9] shadow-none hover:border-transparent hover:bg-[#DDEDFF] md:h-11 disabled:text-[#526782] disabled:opacity-100",
};

export function AuthLayout({ page, children }: {
  page: "login" | "register" | "reset";
  children: React.ReactNode;
}) {
  const login = page === "login";
  const reset = page === "reset";
  const back = (
    <Link
      href={login ? "/" : "/login"}
      className="inline-flex min-h-11 items-center gap-1 text-[15px] font-medium text-[#007AFF] hover:underline"
    >
      <ChevronLeft className="size-5" />
      {login ? "返回首页" : "返回登录"}
    </Link>
  );

  return (
    <main className={cn(
      "min-h-dvh bg-[#F2F2F7] text-[#1D1D1F] [--primary:#007AFF] [--ring:#007AFF] lg:bg-[#F5F5F7]",
      reset ? "lg:grid lg:place-items-center" : "lg:grid lg:grid-cols-[1fr_minmax(30rem,46%)]",
    )}>
      {!reset && (
        <aside className="hidden bg-[#05080D] bg-[radial-gradient(ellipse_at_42%_30%,#367fc52b,transparent_54%),radial-gradient(ellipse_at_65%_42%,#00d9ef17,transparent_48%)] px-12 py-10 text-white lg:flex lg:flex-col xl:px-16">
          <div className="flex items-center justify-between [--brass-400:#A5E6FF] [&_a]:text-sky-200">
            <BrandLockup tone="light" />
            {back}
          </div>
          <div className="my-auto flex flex-col items-center py-7 text-center">
            <div className="aspect-square w-[min(42dvh,100%,27rem)] [--brass-300:#B9EDFF] [--sage-400:#28E3E3]">
              <RangeOfMotionDial />
            </div>
            <p className="mt-6 text-[clamp(2rem,3vw,3rem)] font-semibold tracking-tight">
              {login ? "家属与护士，协同照护" : "创建家属账号，接手照护"}
            </p>
            <p className="mt-4 max-w-md text-base leading-7 text-slate-300">
              {login
                ? "设备连接后可自动采集运动数据，疼痛评分由患者本人或家属主动填报。护士可查看预警并提供护理指导。"
                : "完成邮箱验证后进入家庭照护工作台。护士账号由平台管理员单独开通。"}
            </p>
          </div>
        </aside>
      )}
      <section className="mx-auto flex w-full min-w-0 max-w-[32rem] flex-col justify-center px-4 pb-8 lg:p-6">
        <nav className={cn("flex min-h-16 items-center justify-between gap-2", !reset && "lg:hidden")}>
          {back}
          <BrandLockup subtitle={null} className="gap-1.5 [&_svg]:size-6" />
        </nav>
        <div className={cn(
          "rounded-[24px] bg-white p-5 shadow-[0_4px_24px_#10182806] [overflow-wrap:anywhere] sm:p-8 lg:rounded-[32px] lg:shadow-[0_16px_60px_#1018280d]",
          "[&_a]:text-[#0068D9] [&_a:hover]:underline [&_h1]:text-[26px] [&_h1]:font-semibold lg:[&_h1]:text-3xl",
          "[&_[data-slot=input]]:h-12 [&_[data-slot=input]]:border-[#D8D8DD] [&_[data-slot=input]]:bg-[#FAFAFC] [&_[data-slot=input]]:text-base [&_[data-slot=input]]:shadow-none",
          "[&_[data-slot=input]:focus]:border-[#007AFF] [&_[data-slot=input]:focus]:bg-white [&_[data-slot=input]:focus]:ring-3 [&_[data-slot=input]:focus]:ring-[#007AFF]/15",
        )}>
          {children}
        </div>
      </section>
    </main>
  );
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isDemoLogin = !isLocalAuthConfigured && !isSupabaseConfigured;
  const [role, setRole] = useState<UserRole | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(isDemoLogin ? "demo123456" : "");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function persistRole(nextRole: UserRole) {
    const response = await fetch("/api/auth/role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    const data = (await response.json()) as { role?: UserRole; error?: string };

    if (!response.ok || !data.role) {
      throw new Error(data.error ?? "角色写入失败");
    }

    return data.role;
  }

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!role) {
      setError("请先选择家属端或护士端。");
      return;
    }

    setLoading(true);

    try {
      let authRole: UserRole;
      if (isLocalAuthConfigured) {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, role }),
        });
        const data = (await response.json()) as { role?: UserRole; error?: string };
        if (!response.ok || !data.role) throw new Error(data.error ?? "登录失败");
        authRole = data.role;
      } else if (isSupabaseConfigured && supabase) {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });

        if (signInError) {
          throw new Error(signInError.message);
        }
        authRole = await persistRole(role);
      } else {
        authRole = await persistRole(role);
      }
      writeCachedViewerRole(authRole);
      const next = searchParams.get("next");
      const safeNext = next?.startsWith(defaultPathForRole(authRole)) ? next : defaultPathForRole(authRole);
      router.replace(safeNext);
      router.refresh();
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "登录失败，请检查账号和密码。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout page="login">
      <header>
        <h1>选择登录身份</h1>
        <p className="mt-2 text-sm leading-5 text-[#636366]">
          请选择与你的账号对应的工作台。
        </p>
      </header>

      <form className="mt-5 space-y-4" onSubmit={handleLogin}>
        <div className="grid grid-cols-2 gap-2.5">
          {roleOptions.map((option) => {
            const Icon = option.icon;
            const selected = role === option.role;

            return (
              <button
                key={option.role}
                type="button"
                aria-pressed={selected}
                className={cn(
                  "relative rounded-2xl border p-3 text-left transition-colors focus-visible:outline-[#007AFF]",
                  selected
                    ? "border-[#007AFF] bg-[#EDF6FF] text-[#0068D9] ring-1 ring-[#007AFF]"
                    : "border-[#E5E5EA] hover:bg-[#F5F5F7]",
                )}
                onClick={() => {
                  setRole(option.role);
                  if (isDemoLogin) {
                    setEmail(option.role === "family" ? "family@demo.cn" : "nurse@demo.cn");
                  }
                }}
              >
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition-colors",
                    selected ? "bg-[#007AFF] text-white" : "bg-[#F2F2F7] text-[#636366]",
                  )}
                >
                  <Icon className="size-4.5" />
                </span>
                <span className="mt-2 block text-[0.9375rem] font-semibold tracking-[-0.01em]">{option.title}</span>
                <span className="mt-0.5 block text-[0.75rem] leading-4 text-[#636366]">
                  {option.description}
                </span>
                <span
                  className={cn(
                    "absolute right-3 top-3 flex size-4.5 items-center justify-center rounded-full transition-all duration-250",
                    selected ? "scale-100 bg-[#007AFF] text-white opacity-100" : "scale-75 opacity-0",
                  )}
                >
                  <Check className="size-3" strokeWidth={3} />
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="block text-[0.8125rem] font-medium text-[#3A3A3C]" htmlFor="email">
              邮箱
            </label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <label className="block text-[0.8125rem] font-medium text-[#3A3A3C]" htmlFor="password">
                密码
              </label>
              {isLocalAuthConfigured ? (
                <Link
                  href="/forgot-password"
                  className="text-[0.8125rem] font-medium text-sage-600 underline-offset-4 transition-colors hover:text-ink-800 hover:underline"
                >
                  忘记密码
                </Link>
              ) : null}
            </div>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-md text-[var(--subtle-foreground)] transition-colors hover:text-[#007AFF]"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>
        </div>

        {isDemoLogin ? (
          <p className="text-[13px] leading-5 text-[#636366]">
            当前启用演示登录，选择角色后可直接进入系统。
          </p>
        ) : null}
        {isSupabaseConfigured && !isLocalAuthConfigured ? (
          <p className="text-[13px] leading-5 text-[#636366]">
            当前使用云端正式账号认证，请输入已开通的邮箱与密码。家属与护士账号权限相互隔离。
          </p>
        ) : null}
        {isLocalAuthConfigured ? (
          <p className="text-[13px] leading-5 text-[#636366]">
            当前使用本服务器账号认证。家属与护士账号相互隔离，连续错误登录会被临时限制。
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

        <div className="space-y-2.5 pt-0.5">
          <Button className={cn("group", authButton.primary)} size="lg" type="submit" disabled={loading || !role}>
            {loading ? (
              <span
                aria-hidden="true"
                className="size-4 animate-spin rounded-full border-2 border-white/25 border-t-white"
              />
            ) : null}
            {loading ? "正在登录…" : role ? "登录并进入系统" : "先选择登录身份"}
            {!loading && role ? (
              <ArrowRight className="size-4 transition-transform duration-250 group-hover:translate-x-0.5" />
            ) : null}
          </Button>
          {(isLocalAuthConfigured || isSupabaseConfigured) ? (
            <Button asChild type="button" variant="outline" className={authButton.secondary}>
              <Link href="/register">
                <UserPlus className="size-4" />
                注册家属体验账号
              </Link>
            </Button>
          ) : null}
        </div>
      </form>

      <footer className="mt-5 border-t border-[#E5E5EA] pt-4">
        <AccountLinks showAccountLinks={!isLocalAuthConfigured} />
      </footer>
    </AuthLayout>
  );
}
