"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  CalendarClock,
  ChevronRight,
  Cpu,
  FileCheck2,
  FileText,
  Heart,
  HeartPulse,
  HelpCircle,
  Home,
  LayoutGrid,
  LogOut,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";

import { AccessibilityToggle } from "@/components/accessibility-toggle";
import { BrandLockup } from "@/components/brand";
import type { UserRole } from "@/lib/auth";
import { isLocalAuthConfigured } from "@/lib/local-auth-config";
import { isSupabaseConfigured } from "@/lib/supabase-config";
import { cn } from "@/lib/utils";
import { clearCachedViewerRole, readCachedViewerRole, writeCachedViewerRole } from "@/lib/viewer-role-cache";

const isDemoAuth = !isLocalAuthConfigured && !isSupabaseConfigured;

function isChromelessPath(pathname: string) {
  return (
    /^\/nurse\/patients\/[^/]+\/summary\/?$/.test(pathname) ||
    pathname === "/" ||
    pathname === "/help" ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password" ||
    pathname.startsWith("/legal")
  );
}

function roleFromPathname(pathname: string): UserRole | null {
  if (pathname === "/nurse" || pathname.startsWith("/nurse/")) return "nurse";
  if (pathname === "/family" || pathname.startsWith("/family/")) return "family";
  return null;
}

type RoleResponse = {
  role: UserRole | null;
};

type ProfilePreview = {
  name?: string | null;
  relationToPatient?: string | null;
  department?: string | null;
  title?: string | null;
};

const familyLinks = [
  { href: "/family", label: "首页", helper: "今日状态与提醒", icon: Home },
  { href: "/sensor-live", label: "正在测", helper: "设备数据同步", icon: Radio },
  { href: "/evidence", label: "训练记录", helper: "历史训练与复盘", icon: FileCheck2 },
  { href: "/family/devices", label: "设备连接", helper: "绑定与在线状态", icon: Activity },
  { href: "/appointments", label: "预约护理", helper: "联系护理服务", icon: CalendarClock },
  { href: "/family/profile", label: "我的", helper: "账号与个人信息", icon: UserRound },
];

const nurseLinks = [
  { href: "/nurse", label: "工作台", helper: "患者与待办总览", icon: Stethoscope },
  { href: "/sensor-live", label: "实时", helper: "双传感器数据", icon: Radio },
  { href: "/evidence", label: "回放", helper: "证据与训练复盘", icon: FileCheck2 },
  { href: "/appointments", label: "预约", helper: "护理排期管理", icon: CalendarClock },
  { href: "/nurse/profile", label: "资料", helper: "账号与执业信息", icon: UserRound },
];

function isActive(pathname: string, href: string) {
  if (href === "/family" || href === "/nurse" || href === "/appointments") {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function RoleNavigation() {
  const pathname = usePathname();
  const [role, setRole] = useState<UserRole | null>(() => roleFromPathname(pathname) ?? readCachedViewerRole());
  const [profile, setProfile] = useState<ProfilePreview | null>(null);
  const [switching, setSwitching] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    const inferred = roleFromPathname(pathname);
    if (inferred) {
      setRole(inferred);
      writeCachedViewerRole(inferred);
    }
    if (isChromelessPath(pathname)) return;

    let cancelled = false;

    async function loadRole() {
      try {
        const response = await fetch("/api/auth/role", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as RoleResponse;

        if (!cancelled) {
          setRole(data.role);
          writeCachedViewerRole(data.role);
        }
      } catch {
        // Keep current role state on transient network hiccups.
      }
    }

    void loadRole();

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    if (!role) return;
    let cancelled = false;

    async function loadProfile() {
      try {
        const response = await fetch("/api/profile", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as ProfilePreview | null;
        if (!cancelled && data) {
          setProfile(data);
        }
      } catch {
        // Fallback to role label when profile is not set yet.
      }
    }

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [role]);

  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sheetOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setSheetOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  async function switchRole(nextRole: UserRole) {
    setSwitching(true);

    try {
      const response = await fetch("/api/auth/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = (await response.json()) as { redirectTo?: string };

      if (response.ok) {
        writeCachedViewerRole(nextRole);
        window.location.assign(data.redirectTo ?? "/login");
      }
    } finally {
      setSwitching(false);
    }
  }

  async function logout() {
    clearCachedViewerRole();
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  if (!role || isChromelessPath(pathname)) {
    return null;
  }

  const links = role === "family" ? familyLinks : nurseLinks;
  const oppositeRole: UserRole = role === "family" ? "nurse" : "family";
  const oppositeLabel = role === "family" ? "护士端" : "家属端";
  const summaryHref = role === "family" ? "/family" : "/nurse";
  const isSummaryTab = pathname === "/family" || pathname === "/nurse";
  const isBrowseTab = !isSummaryTab;
  const showMobileAvatar = isSummaryTab || pathname === "/browse";

  const displayName = profile?.name?.trim() || (role === "family" ? "家属账号" : "护士账号");
  const avatarInitial = displayName.slice(0, 1);
  const roleSubtitle =
    role === "family"
      ? profile?.relationToPatient
        ? `家属照护 · ${profile.relationToPatient}`
        : "家庭照护账号 · 数据仅授权可见"
      : [profile?.department, profile?.title].filter(Boolean).join(" · ") || "病区护理账号 · 数据仅授权可见";

  return (
    <>
      {/* ---------- 桌面与平板：持久左侧导航栏（完全保留） ---------- */}
      <nav
        data-app-rail
        aria-label="主导航"
        className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col overflow-y-auto border-r border-hairline bg-white/95 backdrop-blur-md md:flex"
      >
        <div className="relative z-10 flex min-h-full flex-col px-4 pb-5 pt-5">
          <Link href={summaryHref} className="block px-2">
            <BrandLockup tone="dark" subtitle={role === "family" ? "家庭照护工作台" : "病区护理工作台"} />
          </Link>

          <div className="mx-1 mt-5 flex items-center justify-between rounded-xl border border-hairline bg-sand-50 px-3 py-2.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className="status-beacon size-2 rounded-full bg-sage-500" />
              <span className="truncate text-xs font-medium text-ink-800">{role === "family" ? "家属照护视图" : "护理专业视图"}</span>
            </span>
            <ShieldCheck className="size-4 text-sage-600" aria-label="安全会话" />
          </div>

          <div className="mb-2 mt-6 flex items-center justify-between px-3">
            <p className="text-[0.6875rem] font-semibold text-subtle">主要工作区</p>
            <span className="text-[0.6875rem] text-subtle">{links.length} 项</span>
          </div>

          <div className="space-y-1">
            {links.map((item) => {
              const Icon = item.icon;
              const active = isActive(pathname, item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[0.875rem] font-medium transition-all duration-200",
                    active
                      ? "bg-sage-50 text-sage-700 ring-1 ring-inset ring-sage-500/15"
                      : "text-slate-700 hover:bg-sand-50 hover:text-ink-900",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-full bg-sage-500 transition-opacity duration-200",
                      active ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-md border transition-colors", active ? "border-sage-500/15 bg-white shadow-e1" : "border-transparent")}>
                    <Icon className={cn("size-4 transition-colors", active ? "text-sage-600" : "text-slate-500 group-hover:text-sage-600")} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block leading-4">{item.label}</span>
                    <span className={cn("mt-0.5 block truncate text-[0.6875rem] font-normal leading-4", active ? "text-sage-600" : "text-subtle")}>{item.helper}</span>
                  </span>
                  <ChevronRight className={cn("size-3.5 transition-all", active ? "translate-x-0 text-sage-600 opacity-100" : "-translate-x-1 text-subtle opacity-0 group-hover:translate-x-0 group-hover:opacity-100")} />
                </Link>
              );
            })}
          </div>

          <div className="mt-auto space-y-2 border-t border-hairline pt-4">
            <AccessibilityToggle />
            <div className="mb-2 flex items-center gap-3 rounded-xl bg-sand-50 px-3 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brass-200 text-xs font-semibold text-brass-800">
                {role === "family" ? "家" : "护"}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-medium text-ink-800">{role === "family" ? "家属账号" : "护士账号"}</span>
                <span className="mt-0.5 block text-[0.6875rem] text-subtle">数据仅对授权用户可见</span>
              </span>
            </div>
            {role === "nurse" && isDemoAuth ? (
              <button
                type="button"
                onClick={() => switchRole(oppositeRole)}
                disabled={switching}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[0.875rem] font-medium text-slate-600 transition-colors duration-200 hover:bg-sand-50 hover:text-sage-700 disabled:opacity-50"
              >
                <HeartPulse className="size-4 text-subtle" />
                {switching ? "切换中…" : `切换到${oppositeLabel}`}
              </button>
            ) : null}
            <button
              type="button"
              onClick={logout}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[0.875rem] font-medium text-slate-600 transition-colors duration-200 hover:bg-sand-50 hover:text-sage-700"
            >
              <LogOut className="size-4 text-subtle" />
              退出登录
            </button>
          </div>
        </div>
      </nav>

      {/* ---------- 移动端：右上角圆形个人头像入口（参考 Apple Health） ---------- */}
      {showMobileAvatar ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label="个人中心与设置"
          aria-expanded={sheetOpen}
          className="fixed right-4 top-3.5 z-40 grid size-9 place-items-center rounded-full bg-gradient-to-br from-[#0F766E] to-[#0EA5E9] text-[0.875rem] font-semibold text-white ring-2 ring-white shadow-[0_2px_10px_rgba(15,23,42,0.14)] transition-transform duration-150 active:scale-90 md:hidden"
        >
          {avatarInitial}
        </button>
      ) : null}

      {/* ---------- 移动端：右上角全屏个人中心/设置/帮助 Sheet（参考 Apple Health 图3） ---------- */}
      {sheetOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="个人中心与设置"
          className="fixed inset-0 z-[60] overflow-y-auto bg-[#F2F2F7] px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-4 text-[#1C1C1E] md:hidden"
        >
          <div className="mx-auto flex max-w-lg flex-col gap-5">
            {/* 左上角关闭按钮 */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="关闭个人中心"
                className="grid size-10 place-items-center rounded-full bg-white text-[#1C1C1E] shadow-[0_1px_4px_rgba(0,0,0,0.08)] active:scale-90 transition-transform"
              >
                <X className="size-5" strokeWidth={2.2} />
              </button>
              <span className="text-xs font-medium text-[#8E8E93]">账号与设置</span>
              <span className="size-10" aria-hidden />
            </div>

            {/* 居中大头像与姓名 */}
            <div className="flex flex-col items-center pt-1 text-center">
              <div className="grid size-20 place-items-center rounded-full bg-gradient-to-br from-[#0F766E] to-[#0EA5E9] text-[1.75rem] font-bold text-white ring-4 ring-white shadow-[0_6px_20px_rgba(15,118,110,0.22)]">
                {avatarInitial}
              </div>
              <h2 className="mt-3 text-[1.5rem] font-bold tracking-tight text-[#1C1C1E]">{displayName}</h2>
              <p className="mt-1 text-[0.8125rem] text-[#636366]">{roleSubtitle}</p>
            </div>

            {/* 分组 1：个人详细信息与设备 */}
            <div className="divide-y divide-[#F2F2F7] overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
              <Link
                href={role === "family" ? "/family/profile" : "/nurse/profile"}
                onClick={() => setSheetOpen(false)}
                className="flex min-h-[52px] items-center gap-3 px-4 py-3 active:bg-[#F2F2F7]/70"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#007AFF]/10 text-[#007AFF]">
                  <UserRound className="size-4.5" />
                </span>
                <span className="min-w-0 flex-1 text-[1rem] text-[#1C1C1E]">
                  {role === "family" ? "个人资料与患者档案" : "护士资料与执业信息"}
                </span>
                <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
              </Link>
              <Link
                href={role === "family" ? "/family/devices" : "/hardware-demo"}
                onClick={() => setSheetOpen(false)}
                className="flex min-h-[52px] items-center gap-3 px-4 py-3 active:bg-[#F2F2F7]/70"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0F766E]/10 text-[#0F766E]">
                  {role === "family" ? <Smartphone className="size-4.5" /> : <Cpu className="size-4.5" />}
                </span>
                <span className="min-w-0 flex-1 text-[1rem] text-[#1C1C1E]">
                  {role === "family" ? "智能护膝设备绑定" : "硬件与传感器联调"}
                </span>
                <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
              </Link>
            </div>

            {/* 分组 2：偏好与帮助 */}
            <div className="space-y-2">
              <p className="px-3 text-[0.8125rem] font-semibold text-[#636366]">设置与帮助</p>
              <div className="divide-y divide-[#F2F2F7] overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                <AccessibilityToggle variant="row" />
                <Link
                  href="/help"
                  onClick={() => setSheetOpen(false)}
                  className="flex min-h-[52px] items-center gap-3 px-4 py-3 active:bg-[#F2F2F7]/70"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#34C759]/12 text-[#248A3D]">
                    <HelpCircle className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1 text-[1rem] text-[#1C1C1E]">使用帮助与排障</span>
                  <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
                </Link>
              </div>
            </div>

            {/* 分组 3：隐私与协议 */}
            <div className="space-y-2">
              <p className="px-3 text-[0.8125rem] font-semibold text-[#636366]">隐私与合规</p>
              <div className="divide-y divide-[#F2F2F7] overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                <Link
                  href="/legal/privacy"
                  onClick={() => setSheetOpen(false)}
                  className="flex min-h-[50px] items-center gap-3 px-4 py-3 active:bg-[#F2F2F7]/70"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#5856D6]/10 text-[#5856D6]">
                    <ShieldCheck className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1 text-[1rem] text-[#1C1C1E]">隐私政策</span>
                  <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
                </Link>
                <Link
                  href="/legal/terms"
                  onClick={() => setSheetOpen(false)}
                  className="flex min-h-[50px] items-center gap-3 px-4 py-3 active:bg-[#F2F2F7]/70"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#8E8E93]/12 text-[#636366]">
                    <FileText className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1 text-[1rem] text-[#1C1C1E]">用户服务协议</span>
                  <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
                </Link>
                <Link
                  href="/legal/disclaimer"
                  onClick={() => setSheetOpen(false)}
                  className="flex min-h-[50px] items-center gap-3 px-4 py-3 active:bg-[#F2F2F7]/70"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#FF9500]/12 text-[#C93400]">
                    <ShieldAlert className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1 text-[1rem] text-[#1C1C1E]">医疗辅助免责声明</span>
                  <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
                </Link>
              </div>
            </div>

            {/* 分组 4：身份切换（仅演示模式）与退出登录 */}
            <div className="divide-y divide-[#F2F2F7] overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
              {isDemoAuth ? (
                <button
                  type="button"
                  onClick={() => switchRole(oppositeRole)}
                  disabled={switching}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 px-4 py-3 text-[1rem] font-medium text-[#007AFF] active:bg-[#F2F2F7]/70 disabled:opacity-50"
                >
                  <HeartPulse className="size-4.5" />
                  {switching ? "切换中…" : `切换到${oppositeLabel}（演示）`}
                </button>
              ) : null}
              <button
                type="button"
                onClick={logout}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 px-4 py-3 text-[1rem] font-semibold text-[#FF3B30] active:bg-[#F2F2F7]/70"
              >
                <LogOut className="size-4.5" />
                退出登录
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------- 移动端：iOS 26 居中悬浮液态玻璃双 Tab 胶囊（摘要 | 浏览） ---------- */}
      <nav
        aria-label="主导航"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(0.875rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 md:hidden"
      >
        <div
          className={cn(
            "pointer-events-auto flex items-center gap-1 rounded-full p-1.5",
            "border border-white/80 bg-white/84 backdrop-blur-2xl backdrop-saturate-180",
            "shadow-[0_10px_32px_rgba(15,23,42,0.14),0_2px_6px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.92)]",
          )}
        >
          <Link
            href={summaryHref}
            aria-current={isSummaryTab ? "page" : undefined}
            className={cn(
              "flex min-w-[116px] flex-col items-center justify-center gap-0.5 rounded-full px-5 py-2 text-[0.6875rem] font-medium transition-all duration-200 active:scale-95",
              isSummaryTab
                ? "bg-[#007AFF]/[0.12] font-semibold text-[#007AFF]"
                : "text-[#636366] hover:text-[#1C1C1E]",
            )}
          >
            <Heart
              className="size-[20px]"
              strokeWidth={isSummaryTab ? 2.2 : 1.8}
              fill={isSummaryTab ? "currentColor" : "none"}
            />
            <span className="leading-none">摘要</span>
          </Link>

          <Link
            href="/browse"
            aria-current={isBrowseTab ? "page" : undefined}
            className={cn(
              "flex min-w-[116px] flex-col items-center justify-center gap-0.5 rounded-full px-5 py-2 text-[0.6875rem] font-medium transition-all duration-200 active:scale-95",
              isBrowseTab
                ? "bg-[#007AFF]/[0.12] font-semibold text-[#007AFF]"
                : "text-[#636366] hover:text-[#1C1C1E]",
            )}
          >
            <LayoutGrid
              className="size-[20px]"
              strokeWidth={isBrowseTab ? 2.2 : 1.8}
              fill={isBrowseTab ? "currentColor" : "none"}
            />
            <span className="leading-none">浏览</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
