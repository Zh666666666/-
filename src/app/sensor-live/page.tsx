"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  ChevronLeft,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UsersRound,
} from "lucide-react";

import { formatClock, formatNumber } from "@/components/sensor-live/display";
import type { LiveSnapshot } from "@/components/sensor-live/live-snapshot";
import { MeasurementQuality } from "@/components/sensor-live/measurement-quality";
import { Provenance } from "@/components/sensor-live/provenance";
import { RecentFrames } from "@/components/sensor-live/recent-frames";
import { ReviewPriority } from "@/components/sensor-live/review-priority";
import { SensorCharts } from "@/components/sensor-live/sensor-charts";
import { SensorCard } from "@/components/sensor-live/sensor-readings";
import { TrainingAnalysis } from "@/components/sensor-live/training-analysis";
import { StatusNotice } from "@/components/status-notice";
import { SensorAttitudeScene } from "@/components/sensor-attitude-scene";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isLivePair, isTrustedRealtimeSample, REFRESH_MS } from "@/lib/sensor-freshness";
import { liveGuidance } from "@/lib/training-guidance";
import { canAnalyzeSession, matchesAnalysisSession } from "@/lib/ai-evidence";
import type { AiAnalysisItem, DashboardData, PatientSummary } from "@/lib/rehab";

export default function SensorLivePage() {
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [analysesByPatient, setAnalysesByPatient] = useState<Record<string, AiAnalysisItem | null>>({});
  const [patientId, setPatientId] = useState<string | null>(null);
  const [patientName, setPatientName] = useState("康复患者");
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [streamState, setStreamState] = useState<"CONNECTING" | "LIVE" | "FALLBACK">("CONNECTING");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [viewerRole, setViewerRole] = useState<"family" | "nurse" | null>(null);
  const [showProfessional, setShowProfessional] = useState(false);
  const selectedPatientIdRef = useRef<string | null>(null);
  const liveRequestRef = useRef<{ patientId: string; controller: AbortController } | null>(null);
  const streamRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadLive = useCallback(async (id: string) => {
    if (liveRequestRef.current?.patientId === id) return;

    liveRequestRef.current?.controller.abort();
    const request = { patientId: id, controller: new AbortController() };
    liveRequestRef.current = request;
    try {
      const response = await fetch(`/api/sensor-samples?patientId=${encodeURIComponent(id)}&limit=80`, {
        cache: "no-store",
        signal: request.controller.signal,
      });
      if (!response.ok) {
        throw new Error("实时样本读取失败");
      }
      const snapshot = (await response.json()) as LiveSnapshot;
      if (selectedPatientIdRef.current !== id) return;
      setLive(snapshot);
      const observedAt = new Date().toISOString();
      setLastRefresh(observedAt);
      setNowMs(new Date(observedAt).getTime());
    } finally {
      if (liveRequestRef.current === request) liveRequestRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setLoading(true);
      setError(null);

      try {
        const [dashboardResponse, roleResponse] = await Promise.all([
          fetch("/api/dashboard", { cache: "no-store" }),
          fetch("/api/auth/role", { cache: "no-store" }),
        ]);
        if (!dashboardResponse.ok) {
          throw new Error("患者列表读取失败");
        }
        const dashboard = (await dashboardResponse.json()) as DashboardData;
        let resolvedRole: "family" | "nurse" | null = null;
        if (roleResponse.ok) {
          const rolePayload = (await roleResponse.json()) as { role?: "family" | "nurse" | null };
          resolvedRole = rolePayload.role ?? null;
          setViewerRole(resolvedRole);
        }
        const firstPatient = dashboard.patients[0];
        if (!firstPatient) {
          throw new Error("没有可监测的患者档案");
        }
        if (cancelled) return;

        const requestedId = new URLSearchParams(window.location.search).get("patientId");
        const selectedPatient = resolvedRole === "nurse"
          ? dashboard.patients.find((patient) => patient.id === requestedId) ?? firstPatient
          : firstPatient;
        const latestAnalyses = Object.fromEntries(
          dashboard.patients.map((patient) => [
            patient.id,
            dashboard.aiAnalyses.find((item) => item.patientId === patient.id) ?? null,
          ]),
        ) as Record<string, AiAnalysisItem | null>;
        selectedPatientIdRef.current = selectedPatient.id;
        setPatients(dashboard.patients);
        setAnalysesByPatient(latestAnalyses);
        setPatientId(selectedPatient.id);
        setPatientName(selectedPatient.name);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "实时看板加载失败");
          setLoading(false);
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!patientId) return;

    let cancelled = false;
    selectedPatientIdRef.current = patientId;
    setLoading(true);
    setError(null);
    setLive(null);
    setStreamState("CONNECTING");

    const selectedPatient = patients.find((patient) => patient.id === patientId);
    if (selectedPatient) setPatientName(selectedPatient.name);

    const url = new URL(window.location.href);
    url.searchParams.set("patientId", patientId);
    window.history.replaceState(null, "", url);

    void loadLive(patientId)
      .catch((loadError) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "实时看板加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const eventSource = new EventSource(`/api/sensor-samples/stream?patientId=${encodeURIComponent(patientId)}`);
    eventSource.onopen = () => setStreamState("LIVE");
    eventSource.addEventListener("sample", () => {
      if (streamRefreshRef.current) return;
      streamRefreshRef.current = setTimeout(() => {
        streamRefreshRef.current = null;
        void loadLive(patientId).catch(() => setStreamState("FALLBACK"));
      }, REFRESH_MS);
    });
    eventSource.onerror = () => setStreamState("FALLBACK");

    const timer = setInterval(() => {
      void loadLive(patientId).catch(() => {
        // Keep the last good frame; the next tick retries.
      });
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (streamRefreshRef.current) clearTimeout(streamRefreshRef.current);
      streamRefreshRef.current = null;
      eventSource.close();
      if (liveRequestRef.current?.patientId === patientId) {
        liveRequestRef.current.controller.abort();
        liveRequestRef.current = null;
      }
    };
  }, [loadLive, patientId, patients]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  const session = live?.patientId === patientId ? live?.session : null;
  const analysisReady = session && live && canAnalyzeSession(session.status, live.metrics);
  const report = patientId ? analysesByPatient[patientId] ?? null : null;
  const analysis = matchesAnalysisSession(report, patientId, session?.id) ? report : null;

  async function runAnalysis() {
    if (!patientId || !session || !analysisReady) return;
    setAnalyzing(true);
    setError(null);

    try {
      const response = await fetch("/api/ai-analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, sessionId: session.id }),
      });
      const payload = (await response.json()) as AiAnalysisItem & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "分析失败");
      }
      if (selectedPatientIdRef.current !== patientId) return;
      if (!matchesAnalysisSession(payload, patientId, session.id)) throw new Error("分析结果与所选训练不匹配，请刷新页面。");
      setAnalysesByPatient((current) => ({ ...current, [patientId]: payload }));
    } catch (analysisError) {
      if (selectedPatientIdRef.current !== patientId) return;
      setError(analysisError instanceof Error ? analysisError.message : "分析失败");
    } finally {
      setAnalyzing(false);
    }
  }

  const latest = live?.latest ?? null;
  const metrics = live?.metrics ?? null;
  const thighSample = live?.latestByPlacement?.THIGH;
  const shankSample = live?.latestByPlacement?.SHANK;
  const onlineCount = [thighSample, shankSample].filter(s => isTrustedRealtimeSample(s, nowMs)).length;
  const realtimeQualified = isLivePair(thighSample, shankSample, nowMs);
  const dualActive = onlineCount === 2;
  const clinicalReady = realtimeQualified && Boolean(metrics?.clinicalEligible);
  const guidance = liveGuidance(metrics, realtimeQualified, Boolean(latest));
  const urgentWarning = guidance.tone === "urgent";
  const stable = guidance.tone === "stable";
  const { title: familySafetyTitle, detail: familySafetyDetail, action: nextAction } = guidance;

  function selectPatient(nextPatientId: string) {
    selectedPatientIdRef.current = nextPatientId;
    liveRequestRef.current?.controller.abort();
    liveRequestRef.current = null;
    const selectedPatient = patients.find((patient) => patient.id === nextPatientId);
    if (selectedPatient) setPatientName(selectedPatient.name);
    setLive(null);
    setLastRefresh(null);
    setError(null);
    setPatientId(nextPatientId);
  }

  return (
    <main className="app-workspace min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-8 md:pb-10 md:pt-5">
      <section className="mx-auto max-w-7xl space-y-3.5 md:space-y-5">
        {/* 统一顶栏：移动端极简 Apple 轻盈顶栏；平板/桌面端保留深色指挥栏（单 DOM 实例确保双视口无重复控件） */}
        <header className="relative overflow-hidden text-[#1C1C1E] md:rounded-xl md:border md:border-white/8 md:bg-ink-900 md:p-5 md:text-white md:shadow-e3">
          <div className="relative z-10 flex flex-col gap-3 md:gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <Link href="/browse" className="-ml-1 inline-flex items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70 md:hidden">
                <ChevronLeft className="size-4.5" />
                浏览
              </Link>
              <Badge className="hidden gap-2 border border-white/15 bg-white/10 px-2.5 py-1 text-xs text-white md:inline-flex">
                <Activity className="size-4" />
                实时训练
              </Badge>
              <h1 className="mt-0.5 text-[1.75rem] font-bold tracking-tight text-[#1C1C1E] md:mt-3 md:text-3xl md:font-semibold md:tracking-normal md:text-white">
                <span className="md:hidden">实时监测</span>
                <span className="hidden md:inline">现在练得怎么样，一眼看明白。</span>
              </h1>
              {viewerRole === "family" && <Link className="inline-flex min-h-12 items-center font-semibold text-[#0062cc] md:text-white" href="/family/coach">语音跟练模式 →</Link>}
              <p className="mt-2 hidden text-base leading-7 text-[#dbe5df] md:block">
                这里先告诉您设备是否正常、动作完成情况和下一步怎么做。系统拿不准时会明确说“暂时无法判断”，不会把不完整数据当成结论。
              </p>
              <p className="mt-0.5 text-xs text-[#8E8E93] md:mt-2 md:text-[#a8c6b4]">
                患者 {patientName} · 最近更新 {formatClock(lastRefresh)}
              </p>
            </div>

            <div className="grid min-w-0 gap-2.5 md:rounded-lg md:border md:border-white/10 md:bg-white/[0.07] md:p-3 md:backdrop-blur lg:min-w-[420px]">
              <div className="flex items-center justify-between gap-2 md:block">
                {viewerRole === "nurse" ? (
                  <label className="grid min-w-0 flex-1 items-center gap-2 text-xs font-medium text-[#636366] md:text-sm md:text-[#e5dbc9]">
                    <span className="hidden items-center gap-2 md:flex"><UsersRound className="size-4" />当前监测患者</span>
                    <select
                      value={patientId ?? ""}
                      onChange={(event) => selectPatient(event.target.value)}
                      className="h-10 min-w-0 rounded-[14px] bg-white px-3 text-sm font-semibold text-[#1C1C1E] shadow-[0_1px_3px_rgba(0,0,0,0.04)] outline-none md:h-11 md:rounded-lg md:border md:border-white/15 md:bg-[#1b3129] md:text-white md:shadow-none"
                    >
                      {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name} · {patient.id}</option>)}
                    </select>
                  </label>
                ) : (
                  <div className="flex items-center gap-1.5 md:block md:rounded-md md:border md:border-white/10 md:bg-white/[0.08] md:px-3 md:py-2.5">
                    <p className="text-xs text-[#8E8E93] md:text-[#a8c6b4]">当前家人</p>
                    <p className="text-sm font-semibold text-[#1C1C1E] md:mt-1 md:text-base md:font-medium md:text-white">{patientName}</p>
                  </div>
                )}

                <div className="flex shrink-0 items-center gap-1.5 md:mt-2.5 md:grid md:grid-cols-2 md:gap-2">
                  <Button
                    variant="outline"
                    className="h-9 gap-1 rounded-full border-0 bg-white px-3 text-xs font-semibold text-[#007AFF] shadow-[0_1px_3px_rgba(0,0,0,0.06)] md:rounded-lg md:border md:border-white/20 md:bg-white/10 md:px-2 md:text-sm md:text-white md:shadow-none md:hover:bg-white/15 md:hover:text-white"
                    disabled={!patientId || loading}
                    onClick={() => patientId && void loadLive(patientId)}
                  >
                    <RefreshCw className="size-3.5 md:size-4" />
                    刷新
                  </Button>
                  <Button
                    variant="outline"
                    className="h-9 gap-1 rounded-full border-0 bg-white px-3 text-xs font-semibold text-[#1C1C1E] shadow-[0_1px_3px_rgba(0,0,0,0.06)] md:rounded-lg md:border md:border-white/20 md:bg-white/10 md:px-2 md:text-sm md:text-white md:shadow-none md:hover:bg-white/15 md:hover:text-white"
                    onClick={() => setShowProfessional((current) => !current)}
                  >
                    <BrainCircuit className="size-3.5 text-[#007AFF] md:size-4 md:text-white" />
                    {showProfessional ? "返回易懂视图" : "专业详情"}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-[#F2F2F7] rounded-[20px] bg-white py-2.5 text-center text-[0.6875rem] text-[#8E8E93] shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:gap-2 md:divide-x-0 md:rounded-none md:bg-transparent md:py-0 md:text-[#dbe5df] md:shadow-none">
                <span className="px-2 md:rounded-md md:border md:border-white/[0.06] md:bg-white/[0.07] md:py-1.5"><b className="block text-sm text-[#1C1C1E] md:text-white">{streamState === "LIVE" ? "实时" : streamState === "FALLBACK" ? "轮询" : "连接中"}</b>传输方式</span>
                <span className="px-2 md:rounded-md md:border md:border-white/[0.06] md:bg-white/[0.07] md:py-1.5"><b className="block text-sm text-[#0F766E] md:text-white">{onlineCount} 只</b>实时设备</span>
                <span className="px-2 md:rounded-md md:border md:border-white/[0.06] md:bg-white/[0.07] md:py-1.5"><b className="block text-sm text-[#1C1C1E] md:text-white">{clinicalReady ? "可用" : "等待"}</b>训练评估</span>
              </div>
            </div>
          </div>
        </header>

        {error ? <StatusNotice tone="error">{error}</StatusNotice> : null}

        <section className="family-view-enter grid gap-3 md:gap-4 lg:grid-cols-[1.1fr_0.9fr]" aria-label="家属易懂实时状态">
          <Card className={`rounded-[22px] border shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border-2 md:shadow-e1 ${urgentWarning ? "border-red-200 bg-red-50" : stable ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
            <CardContent className="p-4 md:p-6">
              <div className="flex items-start gap-3">
                {urgentWarning ? <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-700 md:mt-1 md:size-6" /> : stable ? <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-700 md:mt-1 md:size-6" /> : <ShieldAlert className="mt-0.5 size-5 shrink-0 text-amber-700 md:mt-1 md:size-6" />}
                <div>
                  <p className="text-xs font-medium text-[#636366] md:text-sm md:text-slate-500">现在是否需要注意</p>
                  <h2 className="mt-0.5 text-base font-semibold text-[#1C1C1E] md:mt-1 md:text-2xl md:text-[#12211c]">{familySafetyTitle}</h2>
                  <p className="mt-1 text-[0.8125rem] leading-5 text-slate-700 md:mt-3 md:text-sm md:leading-7">{familySafetyDetail}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:border-[var(--hairline)] md:shadow-e2">
            <CardContent className="p-4 md:p-6">
              <p className="text-xs font-medium text-[#8E8E93] md:text-sm md:text-slate-500">现在该怎么做</p>
              <p className="mt-1 text-[0.9375rem] font-semibold leading-6 text-[#1C1C1E] md:mt-2 md:text-lg md:leading-8 md:text-[#12211c]">{nextAction}</p>
              <div className="mt-2.5 flex flex-wrap gap-1.5 md:mt-4 md:gap-2">
                <Badge variant={realtimeQualified ? "success" : "warning"}>{realtimeQualified ? "两只设备上传正常" : dualActive ? "两只设备有数据，正在追赶实时" : "等待两只设备实时数据"}</Badge>
                <Badge variant={stable ? "success" : "outline"}>{stable ? "未触发提醒" : guidance.tone === "waiting" ? "等待数据" : "请核对记录"}</Badge>
              </div>
            </CardContent>
          </Card>
        </section>

        <p className="px-0.5 text-xs text-[#8E8E93] md:text-sm md:text-slate-600">这里只看最近 36 秒。整次训练的次数和时长，请在结束后查看训练记录。</p>
        <section className={`grid grid-cols-2 gap-3 md:gap-4 ${showProfessional ? "lg:grid-cols-4" : ""}`} aria-label="最近一段训练情况">
          {[
            ...(showProfessional ? [
              { label: "近期活动范围", value: metrics?.rom.value, suffix: "°", note: clinicalReady ? "已通过质量核对" : "同步实测预览，可信度较低" },
              { label: "最深弯曲角度", value: metrics?.rom.peakFlexion, suffix: "°", note: `训练目标 ${metrics?.rom.targetFlexion ?? "--"}°；仅供护士复核` },
            ] : []),
            { label: showProfessional ? "完成完整屈伸" : "已完成动作", value: metrics?.training.repetitions, suffix: " 次", note: "弯曲后回到起始位置才计一次" },
            { label: showProfessional ? "实际训练时间" : "已经活动", value: metrics?.training.activeDurationSeconds, suffix: " 秒", note: "静止和断开期间不会计入" },
          ].map((item) => (
            <Card key={item.label} className="rounded-[20px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:border-[var(--hairline)] md:shadow-e2">
              <CardContent className="p-3.5 md:p-5">
                <p className="text-xs font-semibold text-[#8E8E93] md:text-sm md:text-slate-500">{item.label}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-[#1C1C1E] md:mt-2 md:text-3xl md:font-semibold md:text-[#12211c]">
                  {typeof item.value === "number" ? formatNumber(item.value, Number.isInteger(item.value) ? 0 : 1) : "--"}
                  <span className="ml-1 text-xs font-medium text-[#8E8E93] md:text-sm md:text-slate-500">{item.suffix}</span>
                </p>
                <p className="mt-1.5 text-[0.6875rem] leading-4 text-[#8E8E93] md:mt-2 md:text-xs md:leading-5 md:text-slate-500">{item.note}</p>
              </CardContent>
            </Card>
          ))}
        </section>

        {!showProfessional ? (
          <button type="button" onClick={() => setShowProfessional(true)} className="flex w-full items-center justify-between rounded-[20px] bg-white px-4 py-3.5 text-left shadow-[0_1px_3px_rgba(0,0,0,0.04)] active:bg-[#F9F9FB] md:rounded-lg md:border md:border-[var(--hairline)] md:px-5 md:py-4 md:shadow-e1 md:hover:bg-slate-50">
            <span>
              <b className="block text-[0.9375rem] text-[#1C1C1E] md:text-base md:text-[#12211c]">查看专业详情</b>
              <span className="mt-0.5 block text-xs text-[#8E8E93] md:mt-1 md:text-sm md:text-slate-500">3D 姿态、原始传感器数值、质量门与公式</span>
            </span>
            <BrainCircuit className="size-5 shrink-0 text-[#007AFF] md:text-emerald-700" />
          </button>
        ) : null}

        {showProfessional ? (
          <div className="min-w-0 space-y-3 [overflow-wrap:anywhere] md:space-y-5">
            <Provenance
              thighSample={thighSample}
              shankSample={shankSample}
              nowMs={nowMs}
              realtimeQualified={realtimeQualified}
            />
            <div className="max-md:overflow-hidden max-md:rounded-[22px]">
              <SensorAttitudeScene key={patientId} thigh={thighSample} shank={shankSample} />
            </div>
            <MeasurementQuality
              live={live}
              realtimeQualified={realtimeQualified}
              onlineCount={onlineCount}
              clinicalReady={clinicalReady}
            >
              <ReviewPriority
                metrics={metrics}
                stable={stable}
                familySafetyTitle={familySafetyTitle}
                familySafetyDetail={familySafetyDetail}
              />
            </MeasurementQuality>
            <div className="grid grid-cols-1 gap-3 md:gap-5 xl:grid-cols-2">
              <SensorCard nowMs={nowMs} placement="THIGH" sample={thighSample} />
              <SensorCard nowMs={nowMs} placement="SHANK" sample={shankSample} />
            </div>
            <SensorCharts live={live} loading={loading} />
            <TrainingAnalysis
              session={session}
              calibrated={metrics?.dataQuality.calibrationStatus === "GOOD"}
              analysisReady={Boolean(patientId && analysisReady)}
              analyzing={analyzing}
              analysis={analysis}
              runAnalysis={runAnalysis}
            />
            <RecentFrames samples={live?.samples ?? []} />
          </div>
        ) : null}
      </section>
    </main>
  );
}
