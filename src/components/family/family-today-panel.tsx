"use client";

import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, ChevronRight, HeartHandshake, Radio, Sparkles } from "lucide-react";

import { MetricEducationDialog } from "@/components/metric-education-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTime, type PatientSummary } from "@/lib/rehab";
import { cn } from "@/lib/utils";
import { companionPlan, darkPanelClass, panelClass, quietPanelClass, type FamilyWorkspace } from "./family-constants";

type Props = {
  patient: PatientSummary | null;
  hardwareOnline: boolean;
  stateLabel: string;
  flexionLabel: string;
  flexionDisplay: string;
  currentAngleValue: number | null;
  targetAngle: number;
  measurementAt: string | null | undefined;
  hasOpenAlert: boolean;
  nextCareStep: string;
  encouragement: string;
  dailyCheckIn: boolean;
  error: string | null;
  onCheckIn: () => void;
  onSelectWorkspace: (workspace: FamilyWorkspace) => void;
};

export function FamilyTodayPanel({
  patient,
  hardwareOnline,
  stateLabel,
  flexionLabel,
  flexionDisplay,
  currentAngleValue,
  targetAngle,
  measurementAt,
  hasOpenAlert,
  nextCareStep,
  encouragement,
  dailyCheckIn,
  error,
  onCheckIn,
  onSelectWorkspace,
}: Props) {
  const angleProgress = currentAngleValue !== null ? Math.max(0, Math.min(1, currentAngleValue / Math.max(1, targetAngle))) : 0;
  const arcLength = 251.33;
  const arcOffset = arcLength * (1 - angleProgress);

  return (
    <>
      {/* 移动端：Apple Health 单层极简摘要流 */}
      <div className="family-view-enter flex flex-col gap-3.5 md:hidden">
        <div className="rounded-[22px] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between text-[0.8125rem]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-sage-700">
              <Activity className="size-4" />
              {flexionLabel}
            </span>
            <span className="text-xs text-[#8E8E93]">
              {measurementAt ? `更新于 ${formatTime(measurementAt)}` : stateLabel}
            </span>
          </div>

          <MetricEducationDialog metric="flexion">
            <button type="button" className="mt-2 flex w-full flex-col items-center py-1 active:opacity-80">
              <div className="relative flex w-full max-w-[230px] flex-col items-center">
                <svg viewBox="0 0 200 112" className="w-full overflow-visible" aria-hidden="true">
                  <defs>
                    <linearGradient id="kneeArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#0F766E" />
                      <stop offset="100%" stopColor="#0EA5E9" />
                    </linearGradient>
                  </defs>
                  <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#E5E5EA" strokeWidth="14" strokeLinecap="round" />
                  <path
                    d="M 20 100 A 80 80 0 0 1 180 100"
                    fill="none"
                    stroke="url(#kneeArcGrad)"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray={arcLength}
                    strokeDashoffset={arcOffset}
                    className="transition-[stroke-dashoffset] duration-700 ease-out"
                  />
                </svg>
                <div className="-mt-14 flex flex-col items-center">
                  <span className="tabular text-[2.625rem] font-bold leading-none tracking-tight text-[#1C1C1E]">{flexionDisplay}</span>
                  <span className="mt-1.5 text-xs font-medium text-[#8E8E93]">
                    阶段目标 {targetAngle}°{currentAngleValue !== null && currentAngleValue < targetAngle ? ` · 距目标 ${(targetAngle - currentAngleValue).toFixed(0)}°` : ""}
                  </span>
                </div>
              </div>
            </button>
          </MetricEducationDialog>

          <Link
            href="/sensor-live"
            className="mt-4 flex items-center justify-between border-t border-[#F2F2F7] pt-3.5 text-[0.875rem] font-medium text-[#1C1C1E] active:opacity-70"
          >
            <span className="inline-flex items-center gap-2">
              <span className={cn("size-2 shrink-0 rounded-full", hardwareOnline ? "bg-[#34C759]" : "bg-[#FF9500]")} />
              <span>{stateLabel}</span>
            </span>
            <span className="inline-flex items-center gap-0.5 text-[0.8125rem] font-semibold text-sage-700">
              实时监测
              <ChevronRight className="size-4" />
            </span>
          </Link>
        </div>

        <div className="divide-y divide-[#F2F2F7] overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <button
            type="button"
            onClick={() => onSelectWorkspace("nurse")}
            className="flex w-full items-center gap-3.5 px-4 py-4 text-left active:bg-[#F2F2F7]/60"
          >
            <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", hasOpenAlert ? "bg-[#FF9500]/15 text-[#C93400]" : "bg-[#0F766E]/12 text-[#0F766E]")}>
              {hasOpenAlert ? <AlertTriangle className="size-5" /> : <HeartHandshake className="size-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.9375rem] font-semibold text-[#1C1C1E]">
                {hasOpenAlert ? "今日重点关注" : "下一步照护建议"}
              </span>
              <span className="mt-0.5 line-clamp-2 block text-[0.8125rem] leading-5 text-[#636366]">{nextCareStep}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-[#C7C7CC]" />
          </button>

          <button
            type="button"
            onClick={onCheckIn}
            disabled={dailyCheckIn}
            className="flex w-full items-center justify-between px-4 py-3.5 text-left active:bg-[#F2F2F7]/60 disabled:opacity-100"
          >
            <span className="inline-flex items-center gap-3 text-[0.9375rem] font-medium text-[#1C1C1E]">
              <CheckCircle2 className={cn("size-5", dailyCheckIn ? "text-[#34C759]" : "text-[#007AFF]")} />
              {dailyCheckIn ? "今日陪伴已打卡" : "完成今日陪伴打卡"}
            </span>
            <span className={cn("rounded-full px-3.5 py-1 text-xs font-semibold", dailyCheckIn ? "bg-[#34C759]/12 text-[#248A3D]" : "bg-[#007AFF] text-white")}>
              {dailyCheckIn ? "已完成" : "打卡"}
            </span>
          </button>
        </div>

        {error ? <p className="rounded-[18px] bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p> : null}
      </div>

      {/* 桌面与平板：双栏视图 */}
      <div className="family-view-enter hidden gap-5 md:grid lg:grid-cols-[1.18fr_0.82fr]">
        <Card className={cn(panelClass, "overflow-hidden")}>
          <CardHeader className="pb-2">
            <p className="section-kicker">今天先做这些</p>
            <CardTitle className="display-md mt-2 text-2xl">今日照护节奏</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 p-6 pt-2">
            <div className="grid gap-4 md:grid-cols-[0.9fr_1.1fr]">
              <div className={cn(darkPanelClass, "p-5")}>
                <div className="flex items-center justify-between text-sm text-[#b6c6bc]">
                  <span>同步状态</span>
                  <Radio className="size-5 text-[#ddb474]" />
                </div>
                <div className="mt-8 flex items-center gap-3">
                  <span className={`sync-dot size-3.5 rounded-full shadow-e3 ${hardwareOnline ? "bg-emerald-300 shadow-emerald-300/50" : "bg-amber-300 shadow-amber-300/40"}`} />
                  <p className="text-2xl font-semibold leading-snug tracking-tight text-balance">{stateLabel}</p>
                </div>
                <p className="mt-4 text-base leading-7 text-[#b6c6bc]">{patient ? `${patient.name}，${patient.roomNumber ?? "居家康复"}` : "正在读取家人信息"}</p>
              </div>

              <MetricEducationDialog metric="flexion">
                <button className={cn(quietPanelClass, "interactive-surface group block p-6 text-left hover:bg-white")}>
                  <div className="flex items-center justify-between text-sm text-[#576860]">
                    <span>{flexionLabel}</span>
                    <Activity className="size-5 text-[#497a62]" />
                  </div>
                  <p className="tabular mt-5 text-6xl font-semibold tracking-normal text-[#3c6552]">{flexionDisplay}</p>
                  <p className="mt-3 text-base leading-7 text-[#576860]">目标角度 {targetAngle}°，点击查看康复科普。</p>
                </button>
              </MetricEducationDialog>
            </div>

            <div className={cn(quietPanelClass, "p-5")}>
              <div className="flex flex-row items-start justify-between gap-4">
                <div>
                  <p className="section-kicker">陪伴小提醒</p>
                  <p className="mt-3 max-w-2xl text-base leading-7 text-[#4d5c53]">{encouragement}</p>
                </div>
                <Button size="lg" className="h-12 shrink-0 rounded-lg text-base" onClick={onCheckIn} disabled={dailyCheckIn}>
                  <CheckCircle2 className="size-5" />
                  {dailyCheckIn ? "今日已陪伴" : "完成陪伴"}
                </Button>
              </div>
              <div className="mt-5 grid gap-2 md:grid-cols-3">
                {companionPlan.map((item, index) => (
                  <p key={item} className="rounded-xl bg-[#e2ede6] px-4 py-3 text-sm font-medium leading-6 text-[#3c6552]">
                    <span className="mr-2 text-[#8f6427]">{index + 1}</span>{item}
                  </p>
                ))}
              </div>
              {dailyCheckIn ? (
                <div className="panel-ink grain relative mt-5 overflow-hidden rounded-xl border border-white/8 px-4 py-4 text-white">
                  <div className="flex items-center gap-3">
                    <Sparkles className="size-6 animate-bounce text-[#ddb474]" />
                    <p className="font-medium">打卡完成，今天已经为康复迈出稳稳的一步。</p>
                  </div>
                  <p className="mt-2 leading-7 text-[#c9d6ce]">您今天做的不只是点一次打卡，而是在告诉家人：恢复慢一点也没关系，我们一起把这段路走稳。</p>
                </div>
              ) : null}
            </div>

            {error ? <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-base font-semibold text-red-700">{error}</p> : null}
          </CardContent>
        </Card>

        <Card className={cn(panelClass, "bg-[#fcf4e4]")}>
          <CardHeader>
            <p className="section-kicker">家属行动提示</p>
            <CardTitle className="display-md mt-2 text-2xl">下一步提醒</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="rounded-xl bg-white/70 p-5 text-xl font-semibold leading-9 text-[#12211c] shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">{nextCareStep}</p>
            <div className="grid gap-3">
              <button type="button" onClick={() => onSelectWorkspace("nurse")} className="interactive-surface group flex items-center justify-between rounded-xl border border-[var(--hairline)] bg-white/70 p-4 text-left hover:bg-white">
                <span>
                  <span className="block font-semibold text-[#12211c]">看护士建议</span>
                  <span className="mt-1 block text-sm leading-6 text-[#576860]">查看护士评估、预警提醒和护理记录。</span>
                </span>
                <ChevronRight className="size-5 text-[#497a62] transition group-hover:translate-x-1" />
              </button>
              <button type="button" onClick={() => onSelectWorkspace("data")} className="interactive-surface group flex items-center justify-between rounded-xl border border-[var(--hairline)] bg-white/70 p-4 text-left hover:bg-white">
                <span>
                  <span className="block font-semibold text-[#12211c]">看数据变化</span>
                  <span className="mt-1 block text-sm leading-6 text-[#576860]">查看护膝上传的角度、频次、时长和疼痛记录。</span>
                </span>
                <ChevronRight className="size-5 text-[#497a62] transition group-hover:translate-x-1" />
              </button>
            </div>
            <Button asChild size="lg" variant="outline" className="w-full border-[var(--hairline-strong)] bg-white/70 text-[#12211c] hover:bg-white">
              <Link href="/appointments">拿不准时预约护士</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
