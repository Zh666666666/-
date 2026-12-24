"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, AlertTriangle, BatteryCharging, BookOpenCheck, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, FileText, HeartHandshake, HeartPulse, Home, Radio, Smartphone, Sparkles, UserPlus } from "lucide-react";

import { MetricEducationDialog, type MetricEducationKey } from "@/components/metric-education-dialog";
import { ManualTrainingRecord } from "@/components/manual-training-record";
import { endToEndLatency, isLivePair } from "@/lib/sensor-freshness";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { subscribeToSharedTables, removeRealtimeChannel } from "@/lib/realtime";
import { createDemoRecord, formatTime, type AiAnalysisItem, type AlertItem, type DashboardData, type KneeDataPoint, type NursingRecordItem, type PatientSummary, type SensorSampleItem } from "@/lib/rehab";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type UploadState = "idle" | "syncing" | "synced" | "error";
type FamilyWorkspace = "today" | "data" | "nurse" | "care";
type SensorLiveSummary = {
  latest: SensorSampleItem | null;
  latestByPlacement: Partial<Record<"THIGH" | "SHANK", SensorSampleItem | null>>;
  sampleCount: number;
  dualActive: boolean;
};
const isClientDemoMode = process.env.NEXT_PUBLIC_APP_MODE === "demo";

function accessDenied(response: Response) {
  return response.status === 401 || response.status === 403;
}

const familyWorkspaces: Array<{ value: FamilyWorkspace; label: string; helper: string; icon: typeof Activity }> = [
  { value: "today", label: "今日陪伴", helper: "先做最重要的事", icon: HeartHandshake },
  { value: "data", label: "数据趋势", helper: "护膝与训练记录", icon: Activity },
  { value: "nurse", label: "护士建议", helper: "分析、预警、指导", icon: FileText },
  { value: "care", label: "照护工具", helper: "预约、资料、学习", icon: Home },
];

const carePromiseCards = [
  {
    title: "先看见人，再看见数值",
    description: "角度、频次和疼痛分只是提醒，护士会同时关注家人的表情、睡眠、害怕和坚持。",
  },
  {
    title: "让家属知道怎么做",
    description: "指导内容会写清楚今天做什么、做到什么程度、什么情况需要暂停并联系护士。",
  },
  {
    title: "不让家属独自扛着",
    description: "异常预警、上门护理和远程指导会形成闭环，家属不是旁观者，而是被支持的照护伙伴。",
  },
];

const companionPlan = ["先问一句疼不疼、累不累", "训练前确认地面防滑和护具位置", "训练后看肿胀、补水、夸一句今天的坚持"];

const careToolCards = [
  {
    title: "预约上门护理",
    description: "疼痛、肿胀、陪练拿不准时，把担心直接交给护士判断。",
    href: "/appointments",
    icon: CalendarClock,
  },
  {
    title: "指导建议记录",
    description: "查看护士已同步的远程指导，方便家属照着做、照着说。",
    href: "/family/guidance",
    icon: FileText,
  },
  {
    title: "设备绑定",
    description: "确认智能护膝连接状态，避免家属误以为数据丢失。",
    href: "/family/devices",
    icon: Smartphone,
  },
  {
    title: "中医康复知识",
    description: "学习按摩、热敷、情志调护和居家安全的温和照护方法。",
    href: "/family/tcm-knowledge",
    icon: BookOpenCheck,
  },
];

const panelClass = "rounded-xl border border-[var(--hairline)] bg-white text-[#12211c] shadow-e2";
const quietPanelClass = "rounded-lg border border-[var(--hairline)] bg-[var(--surface-2)]";
const darkPanelClass = "panel-ink grain rounded-xl border border-white/8 text-white shadow-e3 [&>*]:relative [&>*]:z-10";

type AccessFailure = "expired" | "unlinked";

export default function FamilyPage() {
  const [failure, setFailure] = useState<AccessFailure | null>(null);

  // Unmount all patient state, including form drafts and pending request callbacks.
  if (!failure) return <FamilyDashboard onFailure={setFailure} />;
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      {failure === "expired" ? (
        <Card role="alert">
          <CardHeader><CardTitle>登录已失效，请重新登录</CardTitle></CardHeader>
          <CardContent><Button asChild><a href="/login">重新登录</a></Button></CardContent>
        </Card>
      ) : (
        <section className="flex flex-col gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 shadow-e2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-2 font-semibold text-amber-900"><UserPlus className="size-5" />还差一步即可开始使用</p>
            <p className="mt-1 text-sm leading-6 text-amber-800">创建家人的康复档案，或输入护士提供的一次性关联码。系统不会自动关联陌生患者。</p>
          </div>
          <Button asChild className="shrink-0"><Link href="/family/profile?setup=1">建立康复档案<ChevronRight className="size-4" /></Link></Button>
        </section>
      )}
    </main>
  );
}

function FamilyDashboard({ onFailure }: { onFailure: (failure: AccessFailure) => void }) {
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [latestRecord, setLatestRecord] = useState<KneeDataPoint | null>(null);
  const [recentRecords, setRecentRecords] = useState<KneeDataPoint[]>([]);
  const [aiAnalyses, setAiAnalyses] = useState<AiAnalysisItem[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [nursingRecords, setNursingRecords] = useState<NursingRecordItem[]>([]);
  const [sensorLive, setSensorLive] = useState<SensorLiveSummary | null>(null);
  const [sensorNow, setSensorNow] = useState(() => Date.now());
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [dailyCheckIn, setDailyCheckIn] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState<FamilyWorkspace>("today");
  const [error, setError] = useState<string | null>(null);
  const activePatientId = patient?.id;

  useEffect(() => {
    if (window.location.hash === "#record") setActiveWorkspace("data");
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    let currentId: string | undefined;

    async function refreshSharedData() {
      if (pending || signal.aborted) return;
      pending = true;
      try {
        const response = await fetch("/api/dashboard", { cache: "no-store", signal });
        if (signal.aborted) return;
        if (accessDenied(response)) return onFailure("expired");
        if (!response.ok) throw new Error("Dashboard request failed");
        const dashboard = await response.json() as DashboardData;
        if (signal.aborted) return;
        const current = dashboard.patients.find(item => item.id === currentId) ?? dashboard.patients[0];
        if (!current) return onFailure("unlinked");
        if (currentId && currentId !== current.id) {
          setSensorLive(null);
          setLatestRecord(null);
          setDailyCheckIn(false);
          setUploadState("idle");
        }
        currentId = current.id;
        setPatient(current);
        setRecentRecords(dashboard.records.filter(record => record.patientId === current.id).slice(-5).reverse());
        setAiAnalyses(dashboard.aiAnalyses.filter(item => item.patientId === current.id));
        setAlerts(dashboard.alerts.filter(item => item.patientId === current.id));
        setNursingRecords(dashboard.nursingRecords.filter(item => item.patientId === current.id));
        setError(null);
      } catch {
        if (!signal.aborted) setError("无法读取患者信息，请确认服务已启动。 ");
      } finally {
        pending = false;
      }
    }

    void refreshSharedData();
    const channel = supabase ? subscribeToSharedTables("family-shared-data", refreshSharedData) : null;
    const timer = window.setInterval(refreshSharedData, supabase ? 30000 : 3500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      removeRealtimeChannel(channel);
    };
  }, [onFailure]);

  useEffect(() => {
    if (!activePatientId) return;
    const patientId = activePatientId;
    const controller = new AbortController();
    let pending = false;
    let reconnect: number | undefined;

    async function refreshSensorLive() {
      if (pending || controller.signal.aborted) return;
      pending = true;
      try {
        const response = await fetch(`/api/sensor-samples?patientId=${encodeURIComponent(patientId)}&limit=20`, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]),
        });
        if (!controller.signal.aborted && accessDenied(response)) return onFailure("expired");
        const data = response.ok ? await response.json() as SensorLiveSummary : null;
        if (!controller.signal.aborted) {
          setSensorLive(data);
          setSensorNow(Date.now());
        }
      } catch {
        if (!controller.signal.aborted) setSensorLive(null);
      } finally {
        pending = false;
      }
    }

    // Native EventSource hides the HTTP status of a refused subscription.
    async function listen() {
      const { signal } = controller;
      try {
        const response = await fetch(`/api/sensor-samples/stream?patientId=${encodeURIComponent(patientId)}`, {
          cache: "no-store", signal, headers: { Accept: "text/event-stream" },
        });
        if (signal.aborted) return;
        if (accessDenied(response)) return onFailure("expired");
        if (response.ok && response.body) {
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
          let buffer = "";
          while (!signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            const events = (buffer + value).split("\n\n");
            buffer = events.pop() ?? "";
            if (events.some(event => event.startsWith("event: sample\n"))) void refreshSensorLive();
          }
        }
      } catch {
        // Polling remains active while reconnecting.
      }
      if (!signal.aborted) reconnect = window.setTimeout(listen, 3000);
    }

    void refreshSensorLive();
    void listen();
    const pollTimer = window.setInterval(() => void refreshSensorLive(), 1000);
    const clockTimer = window.setInterval(() => setSensorNow(Date.now()), 500);

    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(clockTimer);
      controller.abort();
      window.clearTimeout(reconnect);
    };
  }, [activePatientId, onFailure]);

  useEffect(() => {
    if (!activePatientId || !isClientDemoMode) {
      return;
    }

    let stopped = false;
    const patientId = activePatientId;

    async function upload() {
      const record = createDemoRecord(patientId);
      setUploadState("syncing");
      setError(null);

      try {
        const response = await fetch("/api/knee-records", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(record),
        });

        if (!stopped && accessDenied(response)) return onFailure("expired");
        if (!response.ok) {
          throw new Error("Upload failed");
        }

        const payload = (await response.json()) as { record: KneeDataPoint };

        if (!stopped) {
          setLatestRecord(payload.record);
          setRecentRecords((current) => [payload.record, ...current].slice(0, 5));
          setUploadState("synced");
        }
      } catch {
        if (!stopped) {
          setUploadState("error");
          setError("本次自动同步失败，系统将在下一轮重试。 ");
        }
      }
    }

    upload();
    const timer = window.setInterval(upload, 5000);

    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [activePatientId, onFailure]);

  const latestHardwareSample = sensorLive?.latest?.patientId === activePatientId ? sensorLive?.latest : null;
  const thigh = sensorLive?.latestByPlacement?.THIGH;
  const shank = sensorLive?.latestByPlacement?.SHANK;
  const hardwareOnline = thigh?.patientId === activePatientId && isLivePair(thigh, shank, sensorNow);
  const hardwareFrameAge = Math.max(endToEndLatency(thigh, sensorNow) ?? 0, endToEndLatency(shank, sensorNow) ?? 0);
  const stateLabel = hardwareOnline
    ? `实时同步 ${(hardwareFrameAge / 1000).toFixed(1)}s`
    : latestHardwareSample?.source === "HARDWARE"
      ? "硬件数据已延迟"
      : uploadState === "syncing"
        ? "演示同步中"
        : uploadState === "error"
          ? "等待重试"
          : "等待 App 实时上传";
  const fallbackRecord = latestRecord ?? recentRecords[0] ?? null;
  const preview = hardwareOnline && latestHardwareSample?.kneeAngleMode === "DUAL_SENSOR" &&
    [thigh?.gatewaySampleId, shank?.gatewaySampleId].includes(latestHardwareSample.gatewaySampleId)
    ? latestHardwareSample.flexionAngle : null;
  const flexion = preview ?? fallbackRecord?.flexionAngle ?? null;
  const measurementAt = preview != null ? latestHardwareSample?.recordedAt : fallbackRecord?.recordedAt;
  const flexionLabel = preview != null ? "双设备弯曲角度预览" : flexion === null ? "等待首次测量" : "上次记录的弯曲角度";
  const flexionDisplay = flexion === null ? "--" : `${flexion.toFixed(0)}°`;
  const frequency = fallbackRecord?.activityFrequency;
  const extension = latestRecord?.extensionAngle ?? recentRecords[0]?.extensionAngle ?? 0;
  const duration = fallbackRecord?.activityDuration;
  const battery = latestRecord?.batteryLevel ?? recentRecords.find((record) => record.batteryLevel !== null)?.batteryLevel ?? null;
  const latestAnalysis = aiAnalyses[0] ?? null;
  const latestAlert = alerts.find(alert => alert.status !== "RESOLVED") ?? alerts[0] ?? null;
  const latestGuidance = nursingRecords[0] ?? null;
  const honorific = (patient?.age ?? 0) >= 70 ? "爷爷/奶奶" : "家人";
  const encouragement = latestRecord
    ? `今天${honorific}又完成了一次努力。角度在变好很重要，愿意坚持、愿意被陪伴也同样重要。`
    : "先不用着急追赶数字，我们会陪着您把每一次疼痛、害怕、进步和坚持都认真记录下来。";
  const hasOpenAlert = Boolean(latestAlert && latestAlert.status !== "RESOLVED");
  const nextCareStep = hasOpenAlert
    ? "先暂停让家人明显不舒服的动作，记录疼痛和肿胀变化，必要时预约护士上门评估。"
    : latestGuidance
      ? "今天优先按护士建议执行，训练前先问感受，训练后把疼痛、肿胀和睡眠变化记下来。"
      : "先完成今日陪伴打卡，再查看最新角度和训练时长；如有疼痛、肿胀或不放心，及时预约护士。";

  const targetAngle = patient?.targetFlexion ?? 110;
  const currentAngleValue = flexion;
  const angleProgress = currentAngleValue !== null ? Math.max(0, Math.min(1, currentAngleValue / Math.max(1, targetAngle))) : 0;
  const arcLength = 251.33;
  const arcOffset = arcLength * (1 - angleProgress);

  return (
    <main className="ambient app-workspace relative min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-ink-900 md:bg-canvas md:px-10 md:pb-10 md:pt-6">

      <section className="relative mx-auto flex max-w-6xl flex-col gap-3.5 md:gap-5">
        {/* ---------- 移动端：Apple Health 大标题顶栏（右上角留给头像入口） ---------- */}
        <header className="flex flex-col gap-1 pr-12 md:hidden">
          {activeWorkspace !== "today" ? (
            <button
              type="button"
              onClick={() => setActiveWorkspace("today")}
              className="-ml-1 inline-flex w-fit items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70"
            >
              <ChevronLeft className="size-4.5" />
              摘要
            </button>
          ) : (
            <p className="text-[0.8125rem] font-medium text-[#8E8E93]">
              {patient ? `${patient.name} · ${patient.age} 岁` : "家庭照护"}
            </p>
          )}
          <h1 className="truncate text-[2rem] font-bold leading-tight tracking-tight text-[#1C1C1E]">
            {activeWorkspace === "today" ? "摘要" : familyWorkspaces.find((w) => w.value === activeWorkspace)?.label ?? "摘要"}
          </h1>
        </header>

        {/* ---------- 桌面与平板：指挥台头部（完全保留） ---------- */}
        <header className="console-header family-view-enter hidden flex-col gap-4 border-b border-[var(--hairline)] pb-6 md:flex">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="min-w-0">
              <p className="eyebrow text-brass-700">Family Console</p>
              <h1 className="display-md mt-2.5 flex flex-wrap items-baseline gap-x-3 text-[1.75rem]">
                <span className="shrink-0">{patient ? patient.name : "家庭照护台"}</span>
                <span className="truncate text-[0.875rem] font-normal tracking-normal text-[var(--muted-foreground)]">
                  {patient ? `${patient.age} 岁 · TKA 术后康复` : "正在读取家人信息"}
                </span>
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline-strong)] bg-white px-3 py-1.5 text-[0.75rem] font-medium text-[#4d5c53] shadow-e1">
                <span className={`sync-dot size-1.5 rounded-full ${hardwareOnline ? "bg-[#2f7d5c]" : "bg-brass-500"}`} />
                {hardwareOnline ? "双传感器实时在线" : "等待真实硬件数据"}
              </span>
              <Button asChild size="sm" variant="brass" className="h-9 rounded-lg px-4">
                <Link href="/appointments">预约护理</Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-9 rounded-lg px-4">
                <Link href="/family/profile">个人资料</Link>
              </Button>
            </div>
          </div>

          {/* 关键读数条：屈曲角 · 阶段目标 · 同步状态，扫一眼即得 */}
          <div className="metric-strip grid grid-cols-3 rounded-xl">
            <div className="border-r border-[var(--hairline)] px-6 py-4">
              <p className="text-[0.6875rem] font-medium tracking-[0.04em] text-[var(--subtle-foreground)]">{flexionLabel}</p>
              <p className="tabular mt-1.5 text-[2rem] font-semibold leading-none tracking-normal text-[#3c6552]">{flexionDisplay}</p>
              {preview == null && measurementAt ? (
                <p className="mt-1.5 truncate text-[0.6875rem] text-[var(--subtle-foreground)]">测于 {formatTime(measurementAt)}</p>
              ) : null}
            </div>
            <div className="px-6 py-4">
              <p className="text-[0.6875rem] font-medium tracking-[0.04em] text-[var(--subtle-foreground)]">阶段目标（因人而异）</p>
              <p className="tabular mt-1.5 text-[2rem] font-semibold leading-none tracking-normal">{targetAngle}°</p>
            </div>
            <div className="min-w-0 border-l border-[var(--hairline)] px-6 py-4">
              <p className="text-[0.6875rem] font-medium tracking-[0.04em] text-[var(--subtle-foreground)]">数据状态</p>
              <p className="mt-2.5 text-[1.0625rem] font-semibold leading-snug">{stateLabel}</p>
            </div>
          </div>
        </header>

        {/* ---------- 桌面与平板：工作区切换（手机端改用 Apple Health 原生摘要列表进入，消除双层 Tab） ---------- */}
        <nav className="family-view-enter sticky top-0 z-30 -mx-1 hidden bg-[var(--canvas)]/92 px-1 py-2 backdrop-blur-md md:block">
          <div className="workspace-tabs inline-flex gap-1 rounded-full border border-[var(--hairline)] bg-white/95 p-1 shadow-e1">
            {familyWorkspaces.map((item) => {
              const Icon = item.icon;
              const active = activeWorkspace === item.value;

              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    "flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-[0.8125rem] font-medium transition-all duration-250 ease-[cubic-bezier(0.32,0.72,0,1)]",
                    active
                      ? "bg-ink-900 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                      : "text-[#576860] hover:bg-[#f0f6f2] hover:text-ink-900",
                  )}
                  onClick={() => setActiveWorkspace(item.value)}
                >
                  <Icon className={cn("size-4 shrink-0", active ? "text-[#edd3a3]" : "text-[#497a62]")} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>

        {activeWorkspace === "today" ? (
          <>
          {/* ---------- 移动端：Apple Health 单层极简摘要流（零嵌套卡片） ---------- */}
          <div className="family-view-enter flex flex-col gap-3.5 md:hidden">
            {/* Hero 卡片：半圆弧形膝关节角度仪 */}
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

            {/* 单层核心提醒与打卡白卡（其余次要功能统一收纳在第二页“浏览”） */}
            <div className="overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] divide-y divide-[#F2F2F7]">
              <button
                type="button"
                onClick={() => setActiveWorkspace("nurse")}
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
                onClick={() => setDailyCheckIn(true)}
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

          {/* ---------- 桌面与平板：原有双栏视图（完全保留） ---------- */}
          <div className="family-view-enter hidden gap-5 md:grid lg:grid-cols-[1.18fr_0.82fr]">
            <Card className={cn(panelClass, "overflow-hidden") }>
              <CardHeader className="pb-1 md:pb-2">
                <p className="section-kicker max-md:!hidden">今天先做这些</p>
                <CardTitle className="display-md text-lg md:mt-2 md:text-2xl">今日照护节奏</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-3 pt-1 md:space-y-5 md:p-6 md:pt-2">
                <div className="grid gap-2 md:grid-cols-[0.9fr_1.1fr] md:gap-4">
                  <div className={cn(darkPanelClass, "px-3 py-2 max-md:flex max-md:items-center max-md:justify-between md:p-5") }>
                    <div className="flex items-center justify-between text-xs md:text-sm text-[#b6c6bc]">
                      <span>同步状态</span>
                      <Radio className="hidden size-5 text-[#ddb474] md:block" />
                    </div>
                    <div className="flex items-center gap-2 md:mt-8 md:gap-3">
                      <span className={`sync-dot size-2 rounded-full shadow-e3 md:size-3.5 ${hardwareOnline ? "bg-emerald-300 shadow-emerald-300/50" : "bg-amber-300 shadow-amber-300/40"}`} />
                      <p className="text-sm leading-snug font-semibold tracking-tight text-balance md:text-2xl">{stateLabel}</p>
                    </div>
                    <p className="mt-3 hidden text-sm leading-6 md:block text-[#b6c6bc] md:mt-4 md:text-base md:leading-7">{patient ? `${patient.name}，${patient.roomNumber ?? "居家康复"}` : "正在读取家人信息"}</p>
                  </div>

                  <MetricEducationDialog metric="flexion">
                    <button className={cn(quietPanelClass, "interactive-surface group grid grid-cols-[1fr_auto] items-center gap-x-2 p-3 text-left md:block hover:bg-white md:p-6") }>
                      <div className="flex items-center justify-between text-xs md:text-sm text-[#576860]">
                        <span>{flexionLabel}</span>
                        <Activity className="hidden size-5 text-[#497a62] md:block" />
                      </div>
                      <p className="tabular col-start-2 row-span-2 row-start-1 text-3xl font-semibold tracking-normal text-[#3c6552] md:mt-5 md:text-6xl">{flexionDisplay}</p>
                      <p className="text-xs leading-5 text-[#576860] md:mt-3 md:text-base md:leading-7">目标角度 {patient?.targetFlexion ?? 110}°<span className="max-md:sr-only">，点击查看康复科普。</span></p>
                    </button>
                  </MetricEducationDialog>
                </div>

                <div className={cn(quietPanelClass, "p-3 md:p-5") }>
                  <div className="flex flex-col gap-2 md:flex-row md:gap-4 md:items-start md:justify-between">
                    <div>
                      <p className="section-kicker">陪伴小提醒</p>
                      <p className="mt-1 max-w-2xl text-sm leading-6 md:mt-3 md:text-base md:leading-7 text-[#4d5c53]">{encouragement}</p>
                    </div>
                    <Button size="lg" className="h-10 rounded-lg text-sm md:h-12 md:text-base" onClick={() => setDailyCheckIn(true)} disabled={dailyCheckIn}>
                      <CheckCircle2 className="size-5" />
                      {dailyCheckIn ? "今日已陪伴" : "完成陪伴"}
                    </Button>
                  </div>
                  <div className="mt-3 grid gap-2 md:mt-5 md:grid-cols-3">
                    {companionPlan.map((item, index) => (
                      <p key={item} className="rounded-lg bg-[#e2ede6] px-3 py-2 text-xs font-medium leading-5 text-[#3c6552] md:rounded-xl md:px-4 md:py-3 md:text-sm md:leading-6">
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

            <Card className={cn(panelClass, "bg-[#fcf4e4]") }>
              <CardHeader>
                <p className="section-kicker">家属行动提示</p>
                <CardTitle className="display-md mt-2 text-xl md:text-2xl">下一步提醒</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="rounded-lg bg-white/70 p-4 text-base font-semibold leading-7 text-[#12211c] shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] md:rounded-xl md:p-5 md:text-xl md:leading-9">{nextCareStep}</p>
                <div className="grid gap-3">
                  <button type="button" onClick={() => setActiveWorkspace("nurse")} className="interactive-surface group flex items-center justify-between rounded-lg border border-[var(--hairline)] bg-white/70 p-3 text-left hover:bg-white md:rounded-xl md:p-4">
                    <span>
                      <span className="block font-semibold text-[#12211c]">看护士建议</span>
                      <span className="mt-1 hidden text-sm leading-6 text-[#576860] sm:block">查看护士评估、预警提醒和护理记录。</span>
                    </span>
                    <ChevronRight className="size-5 text-[#497a62] transition group-hover:translate-x-1" />
                  </button>
                  <button type="button" onClick={() => setActiveWorkspace("data")} className="interactive-surface group flex items-center justify-between rounded-lg border border-[var(--hairline)] bg-white/70 p-3 text-left hover:bg-white md:rounded-xl md:p-4">
                    <span>
                      <span className="block font-semibold text-[#12211c]">看数据变化</span>
                      <span className="mt-1 hidden text-sm leading-6 text-[#576860] sm:block">查看护膝上传的角度、频次、时长和疼痛记录。</span>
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
        ) : null}

        {activeWorkspace === "data" ? (
          <div className="family-view-enter grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
            <Card className={cn(panelClass, "overflow-hidden") }>
              <CardHeader className="pb-2">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#8f6427]">Brace Data</p>
                <CardTitle className="display-md mt-2 text-xl md:text-2xl">数据趋势与设备同步</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6 p-5 pt-2 md:p-6 md:pt-2">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className={cn(darkPanelClass, "p-4 md:p-5") }>
                    <div className="flex items-center justify-between text-sm text-[#b6c6bc]">
                      <span>同步状态</span>
                      <Radio className="size-5 text-[#ddb474]" />
                    </div>
                    <div className="mt-5 flex items-center gap-3 md:mt-8 md:gap-4">
                      <span className={`sync-dot size-5 rounded-full shadow-e3 ${hardwareOnline ? "bg-emerald-300 shadow-emerald-300/50" : "bg-amber-300 shadow-amber-300/40"}`} />
                      <p className="text-2xl font-semibold tracking-tight md:text-3xl">{stateLabel}</p>
                    </div>
                    <p className="mt-3 text-sm leading-6 text-[#b6c6bc] md:mt-4 md:text-base md:leading-7">{patient ? `${patient.name}，${patient.age} 岁，${patient.roomNumber ?? "居家康复"}` : "正在读取家人信息"}</p>
                  </div>

                  <MetricEducationDialog metric="flexion">
                    <button className={cn(quietPanelClass, "p-6 text-left transition-all hover:-translate-y-0.5 hover:bg-white hover:shadow-e3") }>
                      <div className="flex items-center justify-between text-sm text-[#576860]">
                        <span>{flexionLabel}</span>
                        <Activity className="size-5 text-[#497a62]" />
                      </div>
                      <p className="tabular mt-3 text-5xl font-semibold tracking-normal text-[#3c6552] md:mt-5 md:text-6xl">{flexionDisplay}</p>
                      <p className="mt-3 text-base leading-7 text-[#576860]">目标角度 {patient?.targetFlexion ?? 110}°，点击查看康复科普。</p>
                    </button>
                  </MetricEducationDialog>
                </div>

                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-4">
                  <MetricCard icon={Activity} metric="extension" label="伸直度" value={fallbackRecord ? `${extension.toFixed(0)}°` : "未记录"} tone="text-[#2f6076]" />
                  <MetricCard icon={HeartPulse} metric="frequency" label="活动频次" value={frequency != null ? `${frequency} 次` : "未记录"} tone="text-[#3c6552]" />
                  <MetricCard icon={CheckCircle2} metric="duration" label="训练时长" value={duration != null ? `${duration} 分钟` : "未记录"} tone="text-[#8f6427]" />
                  <MetricCard icon={BatteryCharging} metric="battery" label="传感器电量" value={battery === null ? "暂未读取" : `${battery}%`} tone="text-[#3c6552]" />
                </div>
              </CardContent>
            </Card>

            <Card className={panelClass}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#8f6427]">测量记录</p>
                  <CardTitle className="display-md mt-2 text-xl md:text-2xl">最近训练记录</CardTitle>
                </div>
                {patient ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/sensor-live?patientId=${encodeURIComponent(patient.id)}`}>
                      <Radio className="size-4" />实时原始帧
                    </Link>
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-3">
                {patient && !isClientDemoMode ? (
                  <ManualTrainingRecord key={patient.id} patientId={patient.id} onSaved={(record, alert) => {
                    setRecentRecords(rows => [record, ...rows.filter(row => row.id !== record.id)].slice(0, 5));
                    if (alert) setAlerts(rows => [alert, ...rows.filter(row => row.id !== alert.id)]);
                  }} />
                ) : null}
                {recentRecords.length === 0 ? (
                  <p className="rounded-xl bg-white/70 p-5 text-[#576860]">等待第一条智能护膝数据。</p>
                ) : (
                  recentRecords.map((record) => (
                    <div key={record.id} className="rounded-xl border border-[var(--hairline)] bg-white/70 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-lg font-semibold text-[#12211c]">{formatTime(record.recordedAt)}</p>
                          <p className="mt-1 text-sm text-[#576860]">来源：{record.source === "HARDWARE" ? "真实设备测量" : record.source === "MANUAL" ? "人工记录" : record.source === "DEMO" ? "演示数据" : "智能护具"}</p>
                        </div>
                        <Badge variant={record.flexionAngle < 78 ? "destructive" : "success"}>{record.flexionAngle.toFixed(0)}°</Badge>
                      </div>
                      <Separator className="my-3 bg-[#e5dbc9]" />
                      <div className="grid grid-cols-3 gap-2 text-center text-sm">
                        <span className="rounded-2xl bg-[#e2ede6] px-2 py-2 text-[#3c6552]">频次 {record.activityFrequency ?? "--"}</span>
                        <span className="rounded-2xl bg-[#f2ebdf] px-2 py-2 text-[#2f6076]">时长 {record.activityDuration == null ? "--" : `${record.activityDuration}m`}</span>
                        <span className="rounded-2xl bg-[#fbf1dd] px-2 py-2 text-[#6f4c1c]">疼痛 {record.source === "MANUAL" && record.painScore != null ? record.painScore + "/10" : "未填"}</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        ) : null}

        {activeWorkspace === "nurse" ? (
          <div className="family-view-enter grid gap-5 lg:grid-cols-2">
            <Card className={cn(panelClass, "rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:bg-[#fcf4e4] md:shadow-e2")}>
              <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
                <p className="text-xs font-semibold text-[#8f6427]">分析与人工确认</p>
                <CardTitle className="mt-1 flex items-center gap-2 text-lg font-semibold tracking-normal md:mt-2 md:gap-3 md:text-3xl">
                  <Sparkles className="size-5 text-[#8f6427] md:size-7" />
                  护士评估
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-2 md:space-y-4 md:p-6 md:pt-2">
                {latestAnalysis ? (
                  <div className="rounded-xl border border-[var(--hairline)] bg-white/72 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge>系统初步分析 · 等待护士确认</Badge>
                      <span className="text-sm text-[#576860]">{formatTime(latestAnalysis.createdAt)}</span>
                    </div>
                    <p className="mt-4 text-base leading-7 text-[#4d5c53]">{latestAnalysis.report}</p>
                    <p className="mt-4 rounded-xl bg-[#fbf1dd] px-4 py-3 text-sm leading-7 text-[#6f4c1c]">护士会先确认家人的疼痛、睡眠和情绪，再结合数据判断训练强度，不会只用一个角度评价恢复好坏。</p>
                    <p className="mt-3 rounded-xl bg-[#e2ede6] px-4 py-3 text-base font-semibold leading-7 text-[#3c6552]">{latestAnalysis.recommendation}</p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[var(--hairline-strong)] bg-white/60 p-5 text-[#576860]">
                    <p className="text-lg font-medium text-[#12211c]">等待护士评估</p>
                    <p className="mt-2 leading-7">护士评估后，家属可在这里查看康复建议、注意事项和下一步安排。</p>
                  </div>
                )}
                <Button asChild size="lg" variant="outline" className="w-full border-[var(--hairline-strong)] bg-white/70 text-[#12211c] hover:bg-white">
                  <Link href="/family/guidance">查看全部指导建议</Link>
                </Button>
              </CardContent>
            </Card>

            <Card className={cn(panelClass, "rounded-[22px] border-0 shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:shadow-e2")}>
              <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
                <p className="text-xs font-semibold text-[#8f6427]">护士处理记录</p>
                <CardTitle className="mt-1 flex items-center gap-2 text-lg font-semibold tracking-normal md:mt-2 md:gap-3 md:text-3xl">
                  <FileText className="size-5 text-[#497a62] md:size-7" />
                  护士处理动态
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-2 md:space-y-4 md:p-6 md:pt-2">
                {latestAlert ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-950">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant={latestAlert.status === "RESOLVED" ? "success" : "destructive"}>{latestAlert.status === "RESOLVED" ? "已处理" : "待护士处理"}</Badge>
                      <span className="text-sm text-red-700">{formatTime(latestAlert.createdAt)}</span>
                    </div>
                    <div className="mt-4 flex gap-3">
                      <AlertTriangle className="mt-1 size-5 shrink-0 text-red-600" />
                      <div>
                        <p className="font-medium">{latestAlert.title}</p>
                        <p className="mt-2 text-sm leading-6 text-red-800">{latestAlert.message}</p>
                      </div>
                    </div>
                  </div>
                ) : null}

                {latestGuidance ? (
                  <div className="rounded-xl border border-[var(--hairline)] bg-white/70 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="success">护士已同步处理建议</Badge>
                      <span className="text-sm text-[#576860]">{formatTime(latestGuidance.createdAt)}</span>
                    </div>
                    <p className="mt-4 text-base font-semibold leading-7 text-[#12211c]">{latestGuidance.guidance}</p>
                    {latestGuidance.notes ? <p className="mt-3 rounded-xl bg-[#f2ebdf] px-4 py-3 text-sm leading-6 text-[#2f6076]">{latestGuidance.notes}</p> : null}
                  </div>
                ) : null}

                {!latestAlert && !latestGuidance ? (
                  <div className="rounded-xl border border-dashed border-[var(--hairline-strong)] bg-white/60 p-5 text-[#576860]">
                    <p className="text-lg font-medium text-[#12211c]">暂无新的护士处理动态</p>
                    <p className="mt-2 leading-7">暂时没有新的护士留言，这不代表身体一定没有问题。如有疼痛、肿胀或不放心，请暂停训练并预约护士一起看。</p>
                  </div>
                ) : null}

                <Button asChild size="lg" className="w-full">
                  <Link href="/appointments">预约护士一起判断</Link>
                </Button>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {activeWorkspace === "care" ? (
          <div className="family-view-enter grid gap-5">
            <Card className={cn(panelClass, "overflow-hidden bg-[#fcf4e4]") }>
              <CardContent className="grid gap-5 p-5 md:grid-cols-[1.05fr_1.4fr] md:p-6">
                <div className={cn(darkPanelClass, "p-4 md:p-5") }>
                  <Badge className="bg-[#ddb474] text-[#12211c]">护理人文关怀</Badge>
                  <div className="mt-5 flex items-start gap-3">
                    <HeartHandshake className="mt-1 size-8 shrink-0 text-[#ddb474]" />
                    <div>
                      <h2 className="display-md text-2xl md:text-[1.75rem]">训练有节奏，照护有回应。</h2>
                      <p className="mt-4 text-sm leading-7 text-[#c9d6ce] md:text-base">疼痛、肿胀、睡眠和情绪变化都可以被记录、被看见，并及时交给护士判断。</p>
                    </div>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {carePromiseCards.map((item) => (
                    <div key={item.title} className="rounded-xl border border-[var(--hairline)] bg-white/70 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                      <p className="text-base font-semibold text-[#12211c]">{item.title}</p>
                      <p className="mt-2 text-sm leading-6 text-[#576860]">{item.description}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card className={panelClass}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-3 text-3xl font-semibold tracking-normal">
                    <HeartPulse className="size-7 text-[#497a62]" />
                    家属须知
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-base leading-8 text-[#4d5c53]">
                  <p>1. 训练前先问家人“今天哪里最不舒服”，再看切口、肿胀和疼痛变化。</p>
                  <p>2. 家属的语气会影响康复信心，尽量用“我们一起试一点点”代替“你必须多练”。</p>
                  <p>3. 若家人暂时不方便操作，家属可以代为查看数据、确认预约、阅读指导，并把担心写进预约需求。</p>
                </CardContent>
              </Card>

              <Card className={panelClass}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-3 text-3xl font-semibold tracking-normal">
                    <Sparkles className="size-7 text-[#8f6427]" />
                    护理小贴士
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-base leading-8 text-[#4d5c53]">
                  <p>• 训练后先让家人坐稳休息，再轻轻放松小腿和大腿前侧，不要按压切口。</p>
                  <p>• 疼痛、焦虑或睡不好时，不要先责备“练得少”，先记录原因，再联系护士调整节奏。</p>
                  <p>• 夜间起身时请先开灯、坐稳、缓慢站立，家属在旁边扶一把，比催促更安全。</p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {careToolCards.map((item) => {
                const Icon = item.icon;

                return (
                  <Link key={item.href} href={item.href} className="group rounded-2xl border border-[var(--hairline)] bg-[#fdfbf7]/92 p-5 shadow-e3 transition-all hover:-translate-y-1 hover:border-[var(--hairline-strong)] hover:bg-white">
                    <span className="flex size-12 items-center justify-center rounded-xl bg-ink-900 text-brass-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] transition group-hover:scale-105">
                      <Icon className="size-6" />
                    </span>
                    <p className="mt-4 text-lg font-semibold text-[#12211c]">{item.title}</p>
                    <p className="mt-2 text-sm leading-6 text-[#576860]">{item.description}</p>
                  </Link>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function MetricCard({ icon: Icon, metric, label, value, tone }: { icon: typeof Activity; metric: MetricEducationKey; label: string; value: string; tone: string }) {
  return (
    <MetricEducationDialog metric={metric}>
      <button className="rounded-[16px] border border-black/[0.05] bg-[#F9F9FB] p-3.5 text-left transition-all md:rounded-xl md:border-[var(--hairline)] md:bg-white/70 md:p-5 md:shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] md:hover:-translate-y-0.5 md:hover:bg-white md:hover:shadow-e3">
        <div className="flex items-center justify-between text-xs text-[#636366] md:text-sm md:text-[#576860]">
          <span>{label}</span>
          <Icon className={`size-4 md:size-5 ${tone}`} />
        </div>
        <p className={`tabular mt-2 text-2xl font-bold tracking-normal md:mt-4 md:text-4xl md:font-semibold ${tone}`}>{value}</p>
        <p className="mt-1 text-[0.6875rem] font-medium text-[#8E8E93] md:mt-2 md:text-xs md:font-semibold md:text-[#61716a]">点击看说明</p>
      </button>
    </MetricEducationDialog>
  );
}
