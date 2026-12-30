"use client";

import Link from "next/link";
import { RecoveryCurveChart } from "@/components/recovery-curve-chart";
import { NurseSafetyCheck } from "@/components/nurse-safety-check";
import { type ReactNode, type SetStateAction, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Filter,
  FileText,
  HeartPulse,
  RefreshCw,
  Radio,
  Sparkles,
  Stethoscope,
  UsersRound,
  Video,
} from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MetricEducationDialog, type MetricEducationKey } from "@/components/metric-education-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { subscribeToSharedTables, removeRealtimeChannel } from "@/lib/realtime";
import { formatTime, type AlertItem, type DashboardData, type KneeDataPoint } from "@/lib/rehab";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  type GuidanceTemplateKey,
  type SoapTemplateKey,
  type GuidanceState,
  type SoapDraft,
  guidanceTemplateOptions,
  soapTemplateOptions,
  guidanceTemplateFor,
  soapTemplateFor,
  composeSoapAssessment,
  emptySoapDraft,
} from "@/components/nurse/nurse-templates";
import { AlertHandlingDialog, type AlertHandlingPayload } from "@/components/nurse/alert-handling-dialog";
import { rehabPrescriptionPayloadSchema } from "@/lib/rehab-coach";
import { SoapRecordDialog } from "@/components/nurse/soap-record-dialog";
import { NursingRecordCard, ReceiptSummary } from "@/components/nurse/nursing-record-card";
import { CarePathway } from "@/components/nurse/care-pathway";
import { PatientList } from "@/components/nurse/patient-list";

type SyncState = "connecting" | "realtime" | "polling";
type NurseWorkspace = "overview" | "alerts" | "guidance" | "records" | "quality";
type AiState = {
  running: boolean;
  error: string | null;
};

async function fetchDashboard() {
  const response = await fetch("/api/dashboard", { cache: "no-store" });

  if (!response.ok) {
    throw new Error("Dashboard request failed");
  }

  const data = await response.json();
  if (![data?.patients, data?.records, data?.alerts, data?.nursingRecords, data?.aiAnalyses].every(Array.isArray)) {
    throw new Error("Invalid dashboard response");
  }
  return data as DashboardData;
}

function latestRecordFor(records: KneeDataPoint[], patientId: string) {
  return records.filter((record) => record.patientId === patientId).at(-1) ?? null;
}

const nurseWorkspaces: Array<{ value: NurseWorkspace; label: string; helper: string; icon: typeof Activity }> = [
  { value: "overview", label: "总览", helper: "患者与趋势", icon: Stethoscope },
  { value: "alerts", label: "预警", helper: "优先处置", icon: AlertTriangle },
  { value: "guidance", label: "指导", helper: "发起并记录", icon: Video },
  { value: "records", label: "记录", helper: "SOAP 记录", icon: FileText },
  { value: "quality", label: "路径", helper: "护理质量", icon: ClipboardCheck },
];

const nursePanelClass = "min-w-0 rounded-[20px] border-0 bg-white text-[#12211c] shadow-sm md:rounded-xl md:border md:border-[var(--hairline)] md:shadow-e2";

export default function NursePage() {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>("connecting");
  const [guidance, setGuidance] = useState<GuidanceState>({
    guidance: "今天先以坐位主动屈膝为主，每 2 小时 1 组，每组 8-10 次。家属陪练时先询问疼痛和紧张程度，疼痛明显时停止、冷敷并记录变化。",
    notes: "",
    saving: false,
  });
  const [aiState, setAiState] = useState<AiState>({ running: false, error: null });
  const [chartReady, setChartReady] = useState(false);
  const [recordFilter, setRecordFilter] = useState("ALL");
  const [soapByPatient, setSoapByPatient] = useState<Record<string, { pending?: "rx" | "target"; draft: SoapDraft; saving: boolean; message: string | null }>>({});
  const soap = selectedPatientId ? soapByPatient[selectedPatientId] : undefined;
  const soapDraft = soap?.draft ?? emptySoapDraft();

  function updateSoap(changes: { pending?: "rx" | "target"; draft?: SetStateAction<SoapDraft>; saving?: boolean; message?: string | null }) {
    if (!selectedPatientId) return;
    setSoapByPatient(previous => {
      const current = previous[selectedPatientId] ?? { draft: emptySoapDraft(), saving: false, message: null };
      const draft = typeof changes.draft === "function" ? changes.draft(current.draft) : changes.draft ?? current.draft;
      return { ...previous, [selectedPatientId]: { ...current, ...changes, draft } };
    });
  }
  const [activeWorkspace, setActiveWorkspace] = useState<NurseWorkspace>("overview");
  const [patientsExpanded, setPatientsExpanded] = useState(false);

  function switchWorkspace(workspace: NurseWorkspace) {
    setActiveWorkspace(workspace);
    setPatientsExpanded(false);
  }
  const [loadFailed, setLoadFailed] = useState(false);
  const pendingRequest = useRef<symbol | null>(null);

  async function refreshDashboard() {
    const id = Symbol();
    pendingRequest.current = id;
    try {
      const nextDashboard = await fetchDashboard();
      if (id !== pendingRequest.current) return;
      setDashboard(nextDashboard);
      setSelectedPatientId(current => nextDashboard.patients.some(patient => patient.id === current)
        ? current : nextDashboard.patients[0]?.id ?? null);
      setLoadFailed(false);
    } catch {
      if (id === pendingRequest.current) setLoadFailed(true);
    } finally {
      if (id === pendingRequest.current) pendingRequest.current = null;
    }
  }

  useEffect(() => {
    setChartReady(true);
    refreshDashboard();
    return () => { pendingRequest.current = null; };
  }, []);

  useEffect(() => {
    function pollDashboard() {
      if (!pendingRequest.current) refreshDashboard();
    }

    if (!supabase) {
      setSyncState("polling");
      const timer = window.setInterval(pollDashboard, 3500);
      return () => window.clearInterval(timer);
    }

    setSyncState("realtime");
    const channel = subscribeToSharedTables("nurse-dashboard", refreshDashboard, undefined, (status) => {
      setSyncState(status === "SUBSCRIBED" ? "realtime" : "connecting");
    });
    const fallbackTimer = window.setInterval(pollDashboard, 12000);

    return () => {
      window.clearInterval(fallbackTimer);
      removeRealtimeChannel(channel);
    };
  }, []);

  async function createGuidanceRecord() {
    if (!selectedPatientId || !guidance.guidance.trim()) {
      return;
    }

    setGuidance((current) => ({ ...current, saving: true }));

    try {
      const response = await fetch("/api/nursing-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: selectedPatientId,
          nurseName: "刘护士",
          actionType: "REMOTE_GUIDANCE",
          guidance: guidance.guidance,
          notes: guidance.notes,
        }),
      });

      if (!response.ok) {
        throw new Error("Create nursing record failed");
      }

      await refreshDashboard();
    } finally {
      setGuidance((current) => ({ ...current, saving: false }));
    }
  }

  async function handleAlertAction(alert: AlertItem, payload: AlertHandlingPayload) {
    const response = await fetch(`/api/alerts/${encodeURIComponent(alert.id)}/handle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        patientId: alert.patientId,
        expectedTime: payload.action === "HOME_VISIT" ? new Date(payload.expectedTime).toISOString() : null,
      }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error ?? "提交失败，请刷新后核对。");
    }
    await refreshDashboard();
  }

  async function createSoapRecord() {
    if (!selectedPatientId || !soapDraft.guidance.trim()) {
      updateSoap({ message: "请选择患者并填写护理指导摘要。" });
      return;
    }

    const rx = soapDraft.prescription;
    if (rx && !rehabPrescriptionPayloadSchema.safeParse(rx).success) {
      updateSoap({ message: "请核对处方，屈曲角须为 31–150 的整数，疼痛停止阈值须为 1–7 的整数。" });
      return;
    }
    let pending = soap?.pending;
    updateSoap({ saving: true, message: null });

    try {
      if (!pending) {
        const response = await fetch("/api/nursing-records", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patientId: selectedPatientId,
            nurseName: "刘护士",
            actionType: soapDraft.actionType,
            guidance: soapDraft.guidance,
            notes: soapDraft.notes,
            soap: {
              subjective: soapDraft.subjective,
              objective: soapDraft.objective,
              assessment: composeSoapAssessment(soapDraft.diagnosis, soapDraft.assessment),
              plan: soapDraft.plan,
            },
            nextFollowUp: soapDraft.nextFollowUp ? new Date(soapDraft.nextFollowUp).toISOString() : null,
          }),
        });

        if (!response.ok) {
          throw new Error("Create SOAP record failed");
        }
      }
      if (rx) {
        const headers = { "Content-Type": "application/json" };
        if (pending !== "target") {
          pending = "rx";
          const result = await fetch("/api/clinical-checkins", {
            method: "POST", headers,
            body: JSON.stringify({ patientId: selectedPatientId, kind: "REHAB_PRESCRIPTION", payload: rx }),
          });
          if (!result.ok) throw new Error();
        }
        if (rx.customTargetFlexion !== selectedPatient?.targetFlexion) {
          pending = "target";
          const result = await fetch("/api/patients/" + encodeURIComponent(selectedPatientId), {
            method: "PATCH", headers, body: JSON.stringify({ targetFlexion: rx.customTargetFlexion }),
          });
          if (!result.ok) throw new Error();
        }
      }
      updateSoap({ pending: undefined, draft: emptySoapDraft(), message: rx ? "SOAP 已保存，跟练处方已生效。" : "SOAP 护理记录已保存并同步。" });
    } catch {
      updateSoap({ pending, message: pending === "target" ? "SOAP 已保存，处方已下发，但档案目标更新失败，请重试。"
        : pending === "rx" ? "SOAP 已保存，处方下发未确认，请核对后重试。" : "SOAP 护理记录保存失败，未下发处方，请稍后重试。" });
    } finally {
      updateSoap({ saving: false });
      void refreshDashboard();
    }
  }

  async function createAiAnalysis() {
    if (!selectedPatientId) {
      return;
    }

    setAiState({ running: true, error: null });

    try {
      const response = await fetch("/api/ai-analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: selectedPatientId }),
      });

      if (!response.ok) {
        throw new Error("AI analysis request failed");
      }

      await refreshDashboard();
    } catch {
      setAiState({ running: false, error: "智能评估生成失败，请稍后重试。" });
      return;
    }

    setAiState({ running: false, error: null });
  }

  function applyGuidanceTemplate(key: GuidanceTemplateKey) {
    setGuidance((current) => ({ ...current, ...guidanceTemplateFor(key, selectedPatient) }));
    switchWorkspace("guidance");
  }

  function applySoapTemplate(key: SoapTemplateKey) {
    if (soap?.saving || soap?.pending) return;
    const template = soapTemplateFor(key, selectedPatient);
    const label = soapTemplateOptions.find((item) => item.key === key)?.label ?? "SOAP 记录";
    updateSoap({ draft: template, message: `已生成${label}草稿，可继续编辑并保存。` });
    switchWorkspace("records");
  }

  if (loadFailed || !dashboard || dashboard.patients.length === 0) {
    return (
      <main className="mx-auto max-w-xl space-y-4 px-5 pb-28 pt-10 md:p-10">
        <div className="space-y-3 rounded-[22px] bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold text-[#1C1C1E]">护士工作台</h1>
          <p role={loadFailed ? "alert" : "status"} className="text-sm leading-6 text-[#636366]">
            {loadFailed
              ? "看板加载失败，无法确认患者预警状态。"
              : dashboard
                ? "暂无可查看的患者数据。请先生成一次性主管护士归属码，交给已建档的家属在“个人资料与档案”中输入绑定。"
                : "正在加载护士看板…"}
          </p>
          {(loadFailed || dashboard) ? (
            <div className="flex flex-wrap gap-2.5 pt-1">
              {dashboard && !loadFailed ? (
                <Button asChild className="bg-[#007AFF] text-white hover:bg-[#0068D9]">
                  <Link href="/nurse/profile#patient-access">生成主管护士归属码</Link>
                </Button>
              ) : null}
              <Button variant={dashboard && !loadFailed ? "outline" : "default"} onClick={refreshDashboard}>重试</Button>
            </div>
          ) : null}
        </div>
      </main>
    );
  }

  const { patients, records, alerts: allAlerts, nursingRecords, aiAnalyses } = dashboard;
  const alerts = allAlerts.filter(alert => alert.status !== "RESOLVED");
  const patientGuidance = nursingRecords.filter(record => record.patientId === selectedPatientId);
  const filteredNursingRecords = recordFilter === "ALL" ? nursingRecords : nursingRecords.filter((record) => record.actionType === recordFilter);
  const selectedPatient = patients.find((patient) => patient.id === selectedPatientId) ?? null;
  const selectedRecords = selectedPatient ? records.filter((record) => record.patientId === selectedPatient.id).slice(-24) : [];
  const selectedLatest = selectedPatient ? latestRecordFor(records, selectedPatient.id) : null;
  const selectedAnalyses = selectedPatient ? aiAnalyses.filter((analysis) => analysis.patientId === selectedPatient.id) : [];
  const highAlerts = alerts.filter((alert) => alert.severity === "HIGH" || alert.severity === "CRITICAL");
  const chartRows = selectedRecords.map((record) => ({
    time: formatTime(record.recordedAt),
    flexionAngle: record.flexionAngle,
    activityFrequency: record.activityFrequency,
    activityDuration: record.activityDuration,
    painScore: record.source === "MANUAL" ? record.painScore : null,
  }));
  const latestByPatient = patients.map((patient) => latestRecordFor(records, patient.id)).filter(Boolean) as KneeDataPoint[];
  const averageFlexion = latestByPatient.length ? latestByPatient.reduce((sum, record) => sum + record.flexionAngle, 0) / latestByPatient.length : null;
  const averageExtension = latestByPatient.length ? latestByPatient.reduce((sum, record) => sum + record.extensionAngle, 0) / latestByPatient.length : null;
  const durations = latestByPatient.map(record => record.activityDuration).filter(value => value != null);
  const averageDuration = durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null;

  return (
    <main className="ambient app-workspace relative min-h-screen bg-[#F2F2F7] pb-28 text-ink-900 md:bg-canvas md:pb-0">

      <section className="relative mx-auto flex max-w-[1500px] flex-col gap-3.5 px-4 py-4 md:gap-5 md:px-8 md:py-5">
        {/* ---------- 指挥台头部：标题 + 同步状态 + 动作组，一行收纳 ---------- */}
        <header className="console-header family-view-enter flex flex-col gap-4 pr-12 max-md:before:hidden md:border-b md:border-[var(--hairline)] md:pb-6 md:pr-0">
          <div className="flex items-end justify-between gap-2 md:flex-wrap md:gap-x-6 md:gap-y-4">
            <div className="min-w-0">
              <p className="eyebrow hidden text-brass-700 md:block">Nurse Console</p>
              <p className="flex items-center gap-1.5 text-xs font-medium text-[#8E8E93] md:hidden">
                <span className={cn("size-1.5 shrink-0 rounded-full", syncState === "realtime" ? "bg-[#34C759]" : "bg-[#FF9500]")} />
                病区护理 · {syncState === "realtime" ? "实时同步" : syncState === "polling" ? "定时同步" : "连接中"}
              </p>
              <h1 className="display-md mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[2rem] font-bold leading-tight tracking-tight text-[#1C1C1E] md:mt-2.5 md:gap-x-3 md:text-[1.75rem] md:font-semibold">
                <span className="md:hidden">摘要</span>
                <span className="hidden md:inline">病区护理工作台</span>
                <span className="hidden items-center gap-1.5 text-[0.8125rem] font-normal tracking-normal text-[var(--muted-foreground)] md:inline-flex">
                  <span className={cn("sync-dot size-1.5 rounded-full", syncState === "realtime" ? "bg-[#2f7d5c]" : "bg-brass-500")} />
                  {syncState === "realtime" ? "实时数据在线" : syncState === "polling" ? "定时同步在线" : "正在连接数据"}
                </span>
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="outline" className="hidden h-9 rounded-lg px-3 md:inline-flex">
                <Link href="/hardware-demo">
                  <Radio className="size-4" />
                  硬件联调
                </Link>
              </Button>
              <Button size="sm" variant="brass" className="hidden h-9 gap-2 rounded-lg px-4 md:inline-flex" onClick={refreshDashboard}>
                <RefreshCw className="size-4" />
                刷新
              </Button>
            </div>
          </div>
        </header>

        {/* ---------- 工作区切换：分段控件，滚动时贴顶 ---------- */}
        <nav className="family-view-enter sticky top-0 z-30 -mx-4 bg-[#F2F2F7]/90 px-4 py-1 backdrop-blur-xl md:-mx-1 md:bg-[var(--canvas)]/92 md:px-1 md:py-2">
          <div className="workspace-tabs flex gap-0.5 rounded-[12px] bg-[#E5E5EA]/75 p-1 md:inline-flex md:gap-1 md:rounded-full md:border md:border-[var(--hairline)] md:bg-white/95 md:shadow-e1">
            {nurseWorkspaces.map((item) => {
              const Icon = item.icon;
              const active = activeWorkspace === item.value;

              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    "flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[9px] px-1.5 py-1.5 text-[0.8125rem] font-medium transition-all duration-200 md:flex-none md:gap-2 md:rounded-full md:px-4 md:py-2",
                    active
                      ? "bg-white text-[#1C1C1E] shadow-[0_1px_3px_rgba(0,0,0,0.08)] md:bg-ink-900 md:text-white md:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                      : "text-[#636366] hover:text-[#1C1C1E] md:text-[#576860] md:hover:bg-[#f0f6f2] md:hover:text-ink-900",
                  )}
                  onClick={() => switchWorkspace(item.value)}
                >
                  <Icon className={cn("hidden size-4 shrink-0 md:inline-block", active ? "text-[#edd3a3]" : "text-[#497a62]")} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>

        {activeWorkspace === "quality" ? (
          <CarePathway applyGuidanceTemplate={applyGuidanceTemplate} applySoapTemplate={applySoapTemplate} />
        ) : null}

        {activeWorkspace === "overview" ? (
          <>
            {/* 移动端：Apple Health 单行三列紧凑摘要白卡 */}
            <div className="family-view-enter grid grid-cols-3 divide-x divide-[#F2F2F7] rounded-[20px] bg-white py-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:hidden">
              <div className="px-3 text-center">
                <p className="text-[0.6875rem] font-medium text-[#8E8E93]">监测患者</p>
                <p className="tabular mt-0.5 text-xl font-bold text-[#1C1C1E]">{patients.length}</p>
              </div>
              <div className="px-3 text-center">
                <p className="text-[0.6875rem] font-medium text-[#8E8E93]">平均屈曲</p>
                <p className="tabular mt-0.5 text-xl font-bold text-sage-700">{averageFlexion === null ? "--" : `${averageFlexion.toFixed(0)}°`}</p>
              </div>
              <button type="button" onClick={() => switchWorkspace("alerts")} className="px-3 text-center active:opacity-70">
                <p className="text-[0.6875rem] font-medium text-[#8E8E93]">高危预警</p>
                <p className={cn("tabular mt-0.5 text-xl font-bold", highAlerts.length > 0 ? "text-[#FF3B30]" : "text-[#1C1C1E]")}>{highAlerts.length}</p>
              </button>
            </div>

            {/* 桌面与平板：完整 5 卡 KPI 网格（保留） */}
            <div className="family-view-enter hidden gap-4 md:grid md:grid-cols-2 lg:grid-cols-5">
              <StatCard icon={UsersRound} metric="rom" label="监测患者" value={`${patients.length}`} helper="术后康复中" />
              <StatCard icon={Activity} metric="flexion" label="平均屈曲" value={averageFlexion === null ? "--" : `${averageFlexion.toFixed(0)}°`} helper={`${latestByPatient.length} 位患者的最新有效样本`} />
              <StatCard icon={Stethoscope} metric="extension" label="平均伸直" value={averageExtension === null ? "--" : `${averageExtension.toFixed(0)}°`} helper={averageExtension === null ? "等待有效样本" : "越接近 0° 越理想"} />
              <StatCard icon={Clock3} metric="duration" label="平均训练" value={averageDuration === null ? "--" : `${averageDuration.toFixed(0)} 分`} helper={averageDuration === null ? "等待有效样本" : "今日累计时长"} />
              <StatCard icon={BellRing} metric="pain" label="高危预警" value={`${highAlerts.length}`} helper="需优先处理" danger={highAlerts.length > 0} />
            </div>
          </>
        ) : null}

        {activeWorkspace !== "quality" ? (
          <div className="grid min-w-0 grid-cols-1 gap-3 [overflow-wrap:anywhere] md:gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
            <PatientList
              dashboard={dashboard}
              selectedPatient={selectedPatient}
              onRefresh={refreshDashboard}
              collapsible={activeWorkspace !== "overview"}
              expanded={patientsExpanded}
              onToggle={() => setPatientsExpanded(open => !open)}
              onSelect={id => {
                setSelectedPatientId(id);
                setPatientsExpanded(false);
              }}
            />

            <div className="min-w-0 space-y-3 md:space-y-5">
              {activeWorkspace === "overview" && selectedPatient && (
                <>
                  <NurseSafetyCheck key={selectedPatient.id} patient={selectedPatient} />
                  <RecoveryCurveChart key={"curve-" + selectedPatient.id} patient={selectedPatient} records={records} />
                </>
              )}
              {activeWorkspace === "overview" ? (
                <Card className={cn(nursePanelClass, "family-view-enter")}>
                  <CardHeader className="flex flex-col gap-2 md:flex-row md:flex-wrap md:gap-4 md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base md:gap-3 md:text-2xl">
                        <Stethoscope className="hidden md:block md:size-7 text-emerald-700" />
                        {selectedPatient?.name ?? "选择患者"} · 膝关节实时趋势
                      </CardTitle>
                      <p className="mt-2 hidden text-sm text-slate-500 md:block">屈曲角度、活动频次与训练时长自动随护膝数据更新，护士结合疼痛、睡眠和家属反馈判断护理重点。</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedPatient ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/sensor-live?patientId=${encodeURIComponent(selectedPatient.id)}`}>
                            <Radio className="size-4" />查看实时原始帧
                          </Link>
                        </Button>
                      ) : null}
                      {selectedPatient && <Button asChild size="sm" variant="outline">
                        <Link href={`/nurse/patients/${encodeURIComponent(selectedPatient.id)}/summary`}>门诊复诊摘要单</Link>
                      </Button>}
                      {selectedLatest ? (
                        <Badge variant={selectedLatest.flexionAngle < 78 || (selectedLatest.source === "MANUAL" && selectedLatest.painScore != null && selectedLatest.painScore >= 7) ? "destructive" : "success"} className="px-3 py-1 text-sm">
                          最新 {formatTime(selectedLatest.recordedAt)}
                        </Badge>
                      ) : null}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 md:space-y-5">
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
                      <PatientMetric icon={Activity} metric="flexion" label="屈曲角度" value={selectedLatest ? `${selectedLatest.flexionAngle.toFixed(0)}°` : "--"} danger={(selectedLatest?.flexionAngle ?? 100) < 78} />
                      <PatientMetric icon={Stethoscope} metric="extension" label="伸直度" value={selectedLatest ? `${selectedLatest.extensionAngle.toFixed(0)}°` : "--"} danger={(selectedLatest?.extensionAngle ?? 0) > 8} />
                      <PatientMetric icon={HeartPulse} metric="frequency" label="活动频次" value={selectedLatest?.activityFrequency != null ? <>{selectedLatest.activityFrequency} <span className="text-[0.65em] font-medium">次</span></> : "--"} danger={selectedLatest?.activityFrequency != null && selectedLatest.activityFrequency < 6} />
                      <PatientMetric icon={Clock3} metric="duration" label="训练时长" value={selectedLatest?.activityDuration != null ? <>{selectedLatest.activityDuration} <span className="text-[0.65em] font-medium">分</span></> : "--"} danger={selectedLatest?.activityDuration != null && selectedLatest.activityDuration < 18} />
                    </div>

                    <div className="relative h-[210px] min-w-0 rounded-xl border border-slate-200 bg-slate-50 md:h-[340px] md:min-h-[340px]">
                      {chartReady ? (
                        <div className="absolute inset-2 md:inset-4">
                          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <LineChart data={chartRows} margin={{ left: 4, right: 16, top: 18, bottom: 8 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e5dbc9" />
                              <XAxis dataKey="time" tick={{ fontSize: 12 }} stroke="#576860" />
                              <YAxis stroke="#576860" />
                              <Tooltip contentStyle={{ borderRadius: 18, border: "1px solid #e5dbc9" }} />
                              <Line type="monotone" dataKey="flexionAngle" name="屈曲角度" stroke="#2f6076" strokeWidth={3} dot={false} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {activeWorkspace === "overview" ? (
                <Card className={cn(nursePanelClass, "family-view-enter")}>
                  <CardHeader className="flex flex-col gap-2 md:flex-row md:flex-wrap md:gap-4 md:items-start md:justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base md:gap-3 md:text-2xl">
                        <Sparkles className="hidden md:block md:size-7 text-amber-600" />
                        智能关节评估
                      </CardTitle>
                      <p className="mt-2 hidden text-sm text-[#576860] md:block">读取当前患者最新膝关节数据，生成评估报告、护理重点和家属端指导内容。</p>
                    </div>
                    <Button size="lg" variant="elder" className="max-md:h-11 max-md:text-sm" onClick={createAiAnalysis} disabled={!selectedPatient || !selectedLatest || aiState.running}>
                      <Sparkles className="size-5" />
                      {aiState.running ? "正在生成" : "生成智能评估"}
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {aiState.error ? <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{aiState.error}</p> : null}
                    {selectedAnalyses.length === 0 ? (
                      <p className="rounded-2xl bg-[#fcf4e4] p-4 text-sm text-[#576860]">暂无智能评估。生成后可查看评估报告、护理重点和家属端指导内容。</p>
                    ) : (
                      selectedAnalyses.slice(0, 2).map((analysis) => (
                        <div key={analysis.id} className="rounded-xl border border-amber-100 bg-amber-50/80 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Badge className="bg-amber-600 text-white">{analysis.provider}</Badge>
                            <span className="text-xs text-slate-500">{formatTime(analysis.createdAt)}</span>
                          </div>
                          <p className="mt-3 text-sm leading-6 text-slate-700">{analysis.report}</p>
                          <p className="mt-3 rounded-2xl bg-white px-3 py-2 text-sm font-semibold leading-6 text-amber-900">{analysis.recommendation}</p>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              ) : null}

              {activeWorkspace === "guidance" ? (
                <Card className={cn(nursePanelClass, "family-view-enter")}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base md:gap-3 md:text-2xl">
                      <Video className="hidden md:block md:size-7 text-sky-700" />
                      一键远程指导{selectedPatient && ` · ${selectedPatient.name}`}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 md:space-y-4">
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                      {guidanceTemplateOptions.map((item) => (
                        <button key={item.key} type="button" className="rounded-2xl border border-sky-100 bg-sky-50 px-2 py-2 text-left transition-all md:p-3 hover:border-sky-300 hover:bg-sky-100" onClick={() => applyGuidanceTemplate(item.key)}>
                          <span className="block text-sm font-semibold text-sky-950">{item.label}</span>
                          <span className="mt-1 hidden text-xs leading-5 md:block text-sky-700">{item.helper}</span>
                        </button>
                      ))}
                    </div>
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
                      <div className="space-y-3">
                        <Textarea aria-label="指导内容" value={guidance.guidance} onChange={(event) => setGuidance((current) => ({ ...current, guidance: event.target.value }))} />
                        <Input value={guidance.notes} onChange={(event) => setGuidance((current) => ({ ...current, notes: event.target.value }))} placeholder="护理记录备注" />
                      </div>
                      <div className="flex flex-col gap-3">
                        <Button size="lg" variant="elder" className="max-md:h-11 max-md:text-sm" onClick={createGuidanceRecord} disabled={!selectedPatient || guidance.saving}>
                          <Video className="size-5" />
                          {guidance.saving ? "正在记录" : "发起指导并记录"}
                        </Button>
                        <p className="rounded-2xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-900 max-md:bg-transparent max-md:p-0 max-md:text-xs">提交后会形成护理记录，家属端可查看本次指导内容。</p>
                        <p className="rounded-2xl bg-brass-100 p-4 text-sm leading-6 text-brass-800 max-md:bg-transparent max-md:p-0 max-md:text-xs">沟通顺序建议：先安抚担心，再解释数据，最后给出今天能完成的小目标。</p>
                      </div>
                    </div>
                    <ReceiptSummary records={patientGuidance} />
                    {patientGuidance.map(record => <NursingRecordCard key={record.id} record={record} patients={patients} />)}
                  </CardContent>
                </Card>
              ) : null}

              {activeWorkspace === "alerts" ? (
                <Card className="family-view-enter rounded-2xl border border-red-200 bg-red-50 text-red-950 shadow-e4 max-md:border-0 max-md:bg-white max-md:shadow-sm">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base md:gap-3 md:text-xl">
                      <AlertTriangle className="hidden md:block md:size-6 text-red-300" />
                      异常预警
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {alerts.length === 0 ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
                        <CheckCircle2 className="mb-3 size-7" />
                        暂无开放预警。可继续关注家属已读情况和训练依从性。
                      </div>
                    ) : (
                      alerts.map((alert) => {
                        const patient = patients.find((item) => item.id === alert.patientId);

                        return (
                          <div key={alert.id} className="rounded-xl border border-red-200 bg-white/70 p-4 max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:px-0 max-md:py-2">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <Badge variant="destructive" className="mb-1 md:mb-3">{alert.severity}</Badge>
                                <p className="text-base font-medium">{alert.title}</p>
                                <p className="mt-1 text-sm text-red-800">{patient?.name ?? "未知患者"} · {alert.message}</p>
                              </div>
                              <AlertHandlingDialog alert={alert} patient={patient ?? null} onSubmit={handleAlertAction} />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>
              ) : null}

              {activeWorkspace === "records" ? (
                <Card className={cn(nursePanelClass, "family-view-enter")}>
                  <CardHeader className="space-y-3 md:space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <CardTitle className="flex items-center gap-2 text-base md:gap-3 md:text-xl">
                        <FileText className="hidden md:block md:size-6 text-[#497a62]" />
                        SOAP 护理记录
                      </CardTitle>
                      <Badge className="bg-[#e2ede6] text-[#3c6552]">最近记录在前</Badge>
                    </div>
                    <div className="flex items-center gap-2 rounded-2xl border border-[var(--hairline)] bg-white/72 p-2">
                      <Filter className="size-4 text-[#497a62]" />
                      <select aria-label="记录类型" className="min-w-0 w-full bg-transparent text-sm font-semibold text-[#12211c] outline-none" value={recordFilter} onChange={(event) => setRecordFilter(event.target.value)}>
                        <option className="text-[#12211c]" value="ALL">全部记录</option>
                        <option className="text-[#12211c]" value="REMOTE_GUIDANCE">远程指导</option>
                        <option className="text-[#12211c]" value="REHAB_ADJUSTMENT">康复调整</option>
                        <option className="text-[#12211c]" value="HOME_VISIT">上门护理</option>
                        <option className="text-[#12211c]" value="PHONE_CALL">电话随访</option>
                        <option className="text-[#12211c]" value="MEDICATION_REMINDER">用药提醒</option>
                      </select>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 md:space-y-4">
                    <div className="grid grid-cols-3 gap-2">
                      {soapTemplateOptions.map((item) => (
                        <button key={item.key} type="button" className="rounded-2xl border border-[var(--hairline)] bg-white/72 px-2 py-2 text-left transition-all md:p-3 hover:bg-white" onClick={() => applySoapTemplate(item.key)}>
                          <span className="block text-sm font-semibold text-[#12211c]">{item.label}</span>
                          <span className="mt-1 hidden text-xs leading-5 md:block text-[#576860]">{item.helper}</span>
                        </button>
                      ))}
                    </div>
                    <SoapRecordDialog key={selectedPatientId} pending={soap?.pending} selectedPatient={selectedPatient} draft={soapDraft} setDraft={draft => updateSoap({ draft })} saving={soap?.saving ?? false} message={soap?.message ?? null} onSubmit={createSoapRecord} />
                    <ReceiptSummary records={filteredNursingRecords} />
                    {filteredNursingRecords.length === 0 ? (
                      <p className="rounded-2xl bg-white/70 p-4 text-[#576860]">暂无匹配护理记录。</p>
                    ) : (
                      filteredNursingRecords.map((record) => <NursingRecordCard key={record.id} record={record} patients={patients} />)
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function StatCard({ icon: Icon, metric, label, value, helper, danger = false }: { icon: typeof Activity; metric: MetricEducationKey; label: string; value: string; helper: string; danger?: boolean }) {
  return (
    <MetricEducationDialog metric={metric}>
      <button className={cn("interactive-surface min-w-0 rounded-xl border px-2.5 py-2 text-left max-md:last:flex max-md:last:items-center max-md:last:gap-3 shadow-e1 transition-colors hover:bg-[#fdfbf7] md:p-4", danger ? "border-red-200 bg-red-50 text-red-800 ring-2 ring-red-200" : "border-[var(--hairline-strong)] bg-white text-[#12211c]")}>
        <div className={cn("flex items-center justify-between gap-2", danger ? "text-red-700" : "text-[#576860]")}>
          <span className="text-xs md:text-sm">{label}</span>
          <Icon className={cn("size-4 md:size-5", danger ? "text-red-600" : "text-[#497a62]")} />
        </div>
        <p className="tabular mt-0.5 text-xl font-semibold tracking-tight md:mt-4 md:text-4xl">{value}</p>
        <p className={cn("text-[0.6875rem] leading-4 md:mt-2 md:text-sm", danger ? "text-red-700" : "text-[#576860]")}>{helper}<span className="max-md:sr-only"> · 点击科普</span></p>
      </button>
    </MetricEducationDialog>
  );
}

function PatientMetric({ icon: Icon, metric, label, value, danger = false }: { icon: typeof Activity; metric: MetricEducationKey; label: string; value: ReactNode; danger?: boolean }) {
  return (
    <MetricEducationDialog metric={metric}>
      <button className={cn("min-w-0 rounded-lg border px-3 py-2 md:py-3.5 text-left transition-colors hover:border-[#a8c6b4] hover:bg-[#fdfbf7]", danger ? "border-red-200 bg-red-50 text-red-700" : "border-[var(--hairline-strong)] bg-white text-[#12211c]")}>
        <div className="flex items-center justify-between text-sm">
          <span>{label}</span>
          <Icon className="size-5" />
        </div>
        <p className="tabular mt-1 text-xl md:mt-3 md:text-3xl font-semibold tracking-tight whitespace-nowrap tabular-nums">{value}</p>
        <p className="mt-2 hidden text-[0.6875rem] leading-4 md:block font-medium text-balance text-slate-500">点击查看正常范围</p>
      </button>
    </MetricEducationDialog>
  );
}
