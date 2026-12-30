"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BookOpenCheck,
  CalendarClock,
  Cpu,
  FileCheck2,
  FileText,
  HelpCircle,
  PenLine,
  Radio,
  Search,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  X,
} from "lucide-react";

import type { UserRole } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { readCachedViewerRole, writeCachedViewerRole } from "@/lib/viewer-role-cache";

type RoleResponse = {
  role: UserRole | null;
};

type BrowseTile = {
  href: string;
  title: string;
  keywords: string;
  icon: typeof Activity;
  iconColor: string;
  iconBg: string;
};

const familyTiles: BrowseTile[] = [
  {
    href: "/family/coach",
    title: "跟练教练",
    keywords: "处方 语音 跟练 牵伸 冰敷 角度",
    icon: Activity,
    iconColor: "text-[#007AFF]",
    iconBg: "bg-[#007AFF]/10",
  },
  {
    href: "/family/koos-jr",
    title: "膝盖功能自评",
    keywords: "KOOS JR 膝关节 功能 量表 疼痛 僵硬 恢复 趋势",
    icon: TrendingUp,
    iconColor: "text-[#008468]",
    iconBg: "bg-[#008468]/10",
  },
  {
    href: "/family/safety-check",
    title: "安全快筛",
    keywords: "血栓 切口 拍照 抗凝 止痛 用药 打卡 DVT PE",
    icon: ShieldCheck,
    iconColor: "text-[#007AFF]",
    iconBg: "bg-[#007AFF]/10",
  },
  {
    href: "/sensor-live",
    title: "实时监测",
    keywords: "传感器 护膝 实时 弯曲 角度 监测",
    icon: Radio,
    iconColor: "text-[#FF2D55]",
    iconBg: "bg-[#FF2D55]/10",
  },
  {
    href: "/evidence",
    title: "训练记录",
    keywords: "证据 回放 复盘 训练 历史 数据",
    icon: FileCheck2,
    iconColor: "text-[#FF9500]",
    iconBg: "bg-[#FF9500]/12",
  },
  {
    href: "/family/guidance",
    title: "护士指导",
    keywords: "远程 指导 医嘱 建议 确认 护士",
    icon: FileText,
    iconColor: "text-[#0F766E]",
    iconBg: "bg-[#0F766E]/10",
  },
  {
    href: "/appointments",
    title: "预约护理",
    keywords: "上门 护理 预约 随访 护士",
    icon: CalendarClock,
    iconColor: "text-[#007AFF]",
    iconBg: "bg-[#007AFF]/10",
  },
  {
    href: "/family/history",
    title: "历史趋势",
    keywords: "趋势 变化 曲线 历史 对比",
    icon: TrendingUp,
    iconColor: "text-[#5856D6]",
    iconBg: "bg-[#5856D6]/10",
  },
  {
    href: "/family/devices",
    title: "设备连接",
    keywords: "护膝 蓝牙 绑定 传感器 设备 在线",
    icon: Smartphone,
    iconColor: "text-[#32ADE6]",
    iconBg: "bg-[#32ADE6]/12",
  },
  {
    href: "/family/tcm-knowledge",
    title: "康复科普",
    keywords: "中医 科普 按摩 热敷 居家 安全",
    icon: BookOpenCheck,
    iconColor: "text-[#34C759]",
    iconBg: "bg-[#34C759]/12",
  },
  {
    href: "/family#record",
    title: "手工记痛",
    keywords: "疼痛 评分 肿胀 手工 记录",
    icon: PenLine,
    iconColor: "text-[#AF52DE]",
    iconBg: "bg-[#AF52DE]/10",
  },
];

const nurseTiles: BrowseTile[] = [
  {
    href: "/sensor-live",
    title: "实时监测",
    keywords: "双传感器 实时 监测 弯曲 角度",
    icon: Radio,
    iconColor: "text-[#FF2D55]",
    iconBg: "bg-[#FF2D55]/10",
  },
  {
    href: "/evidence",
    title: "证据回放",
    keywords: "证据 回放 复盘 训练 审计",
    icon: FileCheck2,
    iconColor: "text-[#FF9500]",
    iconBg: "bg-[#FF9500]/12",
  },
  {
    href: "/appointments",
    title: "护理预约",
    keywords: "上门 护理 排期 预约 随访",
    icon: CalendarClock,
    iconColor: "text-[#007AFF]",
    iconBg: "bg-[#007AFF]/10",
  },
  {
    href: "/nurse/history",
    title: "历史记录",
    keywords: "历史 趋势 康复 记录 档案",
    icon: TrendingUp,
    iconColor: "text-[#5856D6]",
    iconBg: "bg-[#5856D6]/10",
  },
  {
    href: "/hardware-demo",
    title: "硬件联调",
    keywords: "硬件 网关 传感器 调试 联调",
    icon: Cpu,
    iconColor: "text-[#0F766E]",
    iconBg: "bg-[#0F766E]/10",
  },
  {
    href: "/help",
    title: "使用帮助",
    keywords: "帮助 指南 排障 常见 问题",
    icon: HelpCircle,
    iconColor: "text-[#34C759]",
    iconBg: "bg-[#34C759]/12",
  },
];

export function BrowseClient({ initialRole }: { initialRole: UserRole | null }) {
  const [role, setRole] = useState<UserRole | null>(() => initialRole ?? readCachedViewerRole());
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (initialRole) {
      setRole(initialRole);
      writeCachedViewerRole(initialRole);
    }
  }, [initialRole]);

  useEffect(() => {
    let cancelled = false;
    async function loadRole() {
      try {
        const response = await fetch("/api/auth/role", { cache: "no-store" });
        const data = (await response.json()) as RoleResponse;
        if (!cancelled && data.role) {
          setRole(data.role);
          writeCachedViewerRole(data.role);
        }
      } catch {
        // Keep server/cached role when network is slow.
      }
    }
    void loadRole();
    return () => {
      cancelled = true;
    };
  }, []);

  const tiles = useMemo(() => {
    if (role === "nurse") return nurseTiles;
    if (role === "family") return familyTiles;
    return null;
  }, [role]);

  const filtered = useMemo(() => {
    if (!tiles) return null;
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return tiles;
    return tiles.filter(
      (item) =>
        item.title.toLowerCase().includes(trimmed) ||
        item.keywords.toLowerCase().includes(trimmed),
    );
  }, [query, tiles]);

  return (
    <main className="app-workspace min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:bg-canvas md:px-10 md:pb-10 md:pt-6">
      <section className="mx-auto flex max-w-4xl flex-col gap-4">
        {/* 顶栏：居中“浏览”标题（留出右上角头像空间） */}
        <header className="relative flex min-h-10 items-center justify-center md:justify-start">
          <h1 className="text-[1.125rem] font-semibold tracking-tight text-[#1C1C1E] md:text-[1.75rem] md:font-bold">
            浏览
          </h1>
        </header>

        {/* 搜索框：Apple Health 风格胶囊搜索条（16px 字号防止 iOS Safari 聚焦缩放） */}
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[#8E8E93]"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索功能或记录"
            aria-label="搜索功能或记录"
            className="h-11 w-full rounded-[14px] bg-[#E5E5EA]/75 pl-10 pr-11 text-base text-[#1C1C1E] placeholder:text-[#8E8E93] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30 md:bg-white md:text-sm md:shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="清除搜索"
              className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-[#3A3A3C]"
            >
              <span className="grid size-5.5 place-items-center rounded-full bg-[#8E8E93]/25">
                <X className="size-3.5" />
              </span>
            </button>
          ) : null}
        </div>

        {/* 分类大图标网格（绝不在角色未知时误闪另一端功能） */}
        <div className="space-y-3 pt-1">
          {role ? (
            <h2 className="px-0.5 text-[1.25rem] font-bold tracking-tight text-[#1C1C1E]">
              {role === "nurse" ? "护理类别" : "康复类别"}
            </h2>
          ) : (
            <div aria-hidden="true" className="h-7 w-24 animate-pulse rounded-lg bg-[#E5E5EA]/80" />
          )}

          {filtered === null ? (
            <div aria-busy="true" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 6 }, (_, index) => (
                <div
                  key={index}
                  className="flex min-h-[112px] flex-col justify-between rounded-[22px] bg-white/80 p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
                >
                  <span className="size-10 animate-pulse rounded-[13px] bg-[#F2F2F7]" />
                  <span className="mt-4 block h-5 w-20 animate-pulse rounded-md bg-[#F2F2F7]" />
                </div>
              ))}
            </div>
          ) : filtered.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {filtered.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group flex min-h-[112px] flex-col justify-between rounded-[22px] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-transform duration-150 active:scale-[0.97] hover:shadow-[0_4px_14px_rgba(15,23,42,0.07)]"
                  >
                    <span
                      className={cn(
                        "flex size-10 items-center justify-center rounded-[13px]",
                        item.iconBg,
                      )}
                    >
                      <Icon className={cn("size-[22px]", item.iconColor)} strokeWidth={2.1} />
                    </span>
                    <span className="mt-4 block text-[1.0625rem] font-semibold tracking-tight text-[#1C1C1E]">
                      {item.title}
                    </span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="rounded-[22px] bg-white px-5 py-8 text-center shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
              <p className="text-[0.9375rem] font-medium text-[#636366]">
                未找到与“{query}”相关的功能
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-2 inline-flex min-h-11 items-center px-3 text-sm font-semibold text-[#007AFF]"
              >
                查看全部功能
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
