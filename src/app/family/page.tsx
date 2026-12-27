"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, UserPlus } from "lucide-react";

import { FamilyCarePanel } from "@/components/family/family-care-panel";
import { familyWorkspaces, type FamilyWorkspace, type SensorLiveSummary, type UploadState } from "@/components/family/family-constants";
import { FamilyDataPanel } from "@/components/family/family-data-panel";
import { FamilyNursePanel } from "@/components/family/family-nurse-panel";
import { FamilyTodayPanel } from "@/components/family/family-today-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { removeRealtimeChannel, subscribeToSharedTables } from "@/lib/realtime";
import {
  createDemoRecord,
  formatTime,
  type AiAnalysisItem,
  type AlertItem,
  type DashboardData,
  type KneeDataPoint,
  type NursingRecordItem,
  type PatientSummary,
} from "@/lib/rehab";
import { endToEndLatency, isLivePair } from "@/lib/sensor-freshness";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const isClientDemoMode = process.env.NEXT_PUBLIC_APP_MODE === "demo";

function accessDenied(response: Response) {
  return response.status === 401 || response.status === 403;
}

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
        setRecentRecords(dashboard.records.filter(record => record.patientId === current.id).reverse());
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
    if (!activePatientId || !isClientDemoMode) return;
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
        if (!response.ok) throw new Error("Upload failed");
        const payload = (await response.json()) as { record: KneeDataPoint };
        if (!stopped) {
          setLatestRecord(payload.record);
          setRecentRecords((current) => [payload.record, ...current]);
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

  return (
    <main className="ambient app-workspace relative min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-ink-900 md:bg-canvas md:px-10 md:pb-10 md:pt-6">
      <section className="relative mx-auto flex max-w-6xl flex-col gap-3.5 md:gap-5">
        {/* 移动端：Apple Health 大标题顶栏 */}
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

        {/* 桌面与平板：指挥台头部（已移除与左侧边栏重复的预约/资料按钮） */}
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
            <span className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline-strong)] bg-white px-3.5 py-1.5 text-[0.75rem] font-medium text-[#4d5c53] shadow-e1">
              <span className={`sync-dot size-1.5 rounded-full ${hardwareOnline ? "bg-[#2f7d5c]" : "bg-brass-500"}`} />
              {hardwareOnline ? "双传感器实时在线" : "等待真实硬件数据"}
            </span>
          </div>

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

        <Button asChild className="min-h-12 w-full rounded-2xl text-lg">
          <Link href="/family/coach">开始今天跟练<ChevronRight /></Link>
        </Button>

        {/* 桌面与平板：工作区切换 */}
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

        {activeWorkspace === "today" && (
          <div className="grid grid-cols-2 gap-2.5">
            <Link href="/family/safety-check" className="flex flex-col justify-between rounded-[18px] bg-white px-3.5 py-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)] active:bg-[#F9F9FB]">
              <span className="flex items-center justify-between text-[0.9375rem] font-semibold text-[#0062cc]">
                安全快筛
                <ChevronRight className="size-4 shrink-0" />
              </span>
              <span className="mt-0.5 text-xs text-[#636366]">今日必做 · 约 30 秒</span>
            </Link>
            <Link href="/family/koos-jr" className="flex flex-col justify-between rounded-[18px] bg-white px-3.5 py-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)] active:bg-[#F9F9FB]">
              <span className="flex items-center justify-between text-[0.9375rem] font-semibold text-[#0062cc]">
                膝盖自评
                <ChevronRight className="size-4 shrink-0" />
              </span>
              <span className="mt-0.5 text-xs text-[#636366]">KOOS JR · 7 题</span>
            </Link>
          </div>
        )}
        {activeWorkspace === "today" ? (
          <FamilyTodayPanel
            patient={patient}
            hardwareOnline={hardwareOnline}
            stateLabel={stateLabel}
            flexionLabel={flexionLabel}
            flexionDisplay={flexionDisplay}
            currentAngleValue={flexion}
            targetAngle={targetAngle}
            measurementAt={measurementAt}
            hasOpenAlert={hasOpenAlert}
            nextCareStep={nextCareStep}
            encouragement={encouragement}
            dailyCheckIn={dailyCheckIn}
            error={error}
            onCheckIn={() => setDailyCheckIn(true)}
            onSelectWorkspace={setActiveWorkspace}
          />
        ) : null}

        {activeWorkspace === "data" ? (
          <FamilyDataPanel
            patient={patient}
            isDemoMode={isClientDemoMode}
            hardwareOnline={hardwareOnline}
            stateLabel={stateLabel}
            flexionLabel={flexionLabel}
            flexionDisplay={flexionDisplay}
            fallbackRecord={fallbackRecord}
            extension={extension}
            frequency={frequency}
            duration={duration}
            battery={battery}
            recentRecords={recentRecords}
            onManualSaved={(record, alert) => {
              setRecentRecords(rows => [record, ...rows.filter(row => row.id !== record.id)]);
              if (alert) setAlerts(rows => [alert, ...rows.filter(row => row.id !== alert.id)]);
            }}
          />
        ) : null}

        {activeWorkspace === "nurse" ? (
          <FamilyNursePanel latestAnalysis={latestAnalysis} latestAlert={latestAlert} latestGuidance={latestGuidance} />
        ) : null}

        {activeWorkspace === "care" ? <FamilyCarePanel /> : null}
      </section>
    </main>
  );
}
