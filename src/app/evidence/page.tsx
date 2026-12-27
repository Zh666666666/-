"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Download,
  FileCheck2,
  Gauge,
  RotateCcw,
  ShieldCheck,
  Upload,
  type LucideIcon,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { StatusNotice } from "@/components/status-notice";
import type { Diagnosis } from "@/app/api/evidence/diagnose/route";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { evidenceDiagnostics } from "@/lib/evidence-diagnostics";
import { Textarea } from "@/components/ui/textarea";
import {
  createReviewedEvidenceReport,
  isEvidenceLoopComplete,
  parseLocalEvidencePackage,
  summarizeEvidencePackage,
  type EvidenceReview,
  type LocalEvidencePackage,
} from "@/lib/evidence-package";

function formatTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

function reviewStorageKey(sessionId: string) {
  return `tka-evidence-review:${sessionId}`;
}

function loadReviews(sessionId: string): Record<string, EvidenceReview> {
  try {
    const raw = window.localStorage.getItem(reviewStorageKey(sessionId));
    return raw ? JSON.parse(raw) as Record<string, EvidenceReview> : {};
  } catch {
    return {};
  }
}

function saveReviews(sessionId: string, reviews: Record<string, EvidenceReview>) {
  window.localStorage.setItem(reviewStorageKey(sessionId), JSON.stringify(reviews));
}

function downloadJson(fileName: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

type Device = ReturnType<typeof evidenceDiagnostics>[number];
const sides = { ALL: "全部", THIGH: "大腿 THIGH", SHANK: "小腿 SHANK" };
const channels = [
  { label: "Roll", angle: "roll", energy: "Ex", color: "#0071ce" },
  { label: "Pitch", angle: "pitch", energy: "Ey", color: "#008467" },
  { label: "Yaw", angle: "yaw", energy: "Ez", color: "#b85c00" },
] as const;

function DeviceHealth({ device }: { device: Device }) {
  const { health: h, axes, findings } = device;
  const flagged = findings.length > 0;
  return (
    <Card className="min-w-0 space-y-4 rounded-[22px] border-0 bg-white p-4 text-sm tabular-nums shadow-sm md:p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{sides[axes.placement]}</h3>
          <p className="break-all text-xs text-slate-600">{axes.deviceId}</p>
        </div>
        <Badge variant={flagged ? "destructive" : "success"} className="shrink-0">
          {flagged ? <AlertTriangle /> : <CheckCircle2 />}
          {flagged ? "IMU 异常" : "IMU 未见异常"}
        </Badge>
      </div>
      <dl className="divide-y divide-slate-100">
        {[
          ["全零加速度帧", `${h.accelAllZeroFrames} / ${h.frameCount}（${(h.accelAllZeroRatio * 100).toFixed(1)}%）`],
          ["全零周期性", `${h.accelAllZeroSegments} 段 · ${h.periodicity ? "呈周期性" : "未确认周期性"}`],
          ...(h.medianIntervalMs === null ? [] : [["段起点中位间隔", `${h.medianIntervalMs} ms`]]),
          ["近饱和尖峰", `${h.nearSaturationFrames} 帧`],
          ["姿态背离窗口", `${h.divergenceWindows} 个`],
          ["同时间戳重复", `${axes.sameTimestampCount} 帧`],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-1 py-2">
            <dt className="text-slate-600">{label}</dt><dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {findings.some(f => f.code === "GYRO_ZERO_POSE_MOTION") && (
        <p className="text-red-800">姿态发生变化，但陀螺仪读数接近零。</p>
      )}
      <div className="space-y-2">
        <p className="font-semibold">主运动轴 · {axes.dominantAxis ?? "不可判定"}</p>
        <div className="grid grid-cols-[1fr_auto] text-xs text-slate-600">
          <span>陀螺能量占比</span><span>跨度 P95−P05</span>
        </div>
        {channels.map(({ label, angle, energy, color }) => {
          const ratio = axes[energy];
          return (
            <div key={angle} className="grid grid-cols-[4rem_1fr_3.5rem_4rem] items-center gap-1 text-xs">
              <span>{label} · {energy}</span>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full" style={{ backgroundColor: color, width: `${(ratio ?? 0) * 100}%` }} />
              </div>
              <span className="text-right">{ratio === null ? "—" : `${(ratio * 100).toFixed(1)}%`}</span>
              <span className="text-right">{axes[angle].toFixed(1)}°</span>
            </div>
          );
        })}
      </div>
      {axes.advice && <p className="rounded-xl bg-amber-50 p-3 leading-6 text-amber-900">{axes.advice}</p>}
    </Card>
  );
}

function DiagnosisCard({ evidence }: { evidence: LocalEvidencePackage }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Diagnosis | null>(null);

  const movement = result?.metrics.movementQuality;

  async function generate() {
    setPending(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/evidence/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evidencePackage: evidence }),
      });
      const data = await response.json();
      if (!response.ok) setError(data.error || "生成失败，请核对登录状态及证据包。");
      else setResult(data);
    } catch {
      setError("无法读取诊断结果，请检查网络并重试。");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="min-w-0 space-y-4 rounded-[22px] border-0 bg-white p-4 text-sm leading-6 shadow-sm [overflow-wrap:anywhere] md:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-lg font-semibold">康复监测与人工复核</h2>
          <p className="text-slate-600">点击后将完整证据包上传至本站（请求上限 5 MB）。如已配置外部模型，将发送去标识化指标及采样片段。仅供复核，非疾病诊断。</p>
        </div>
        <Button onClick={generate} disabled={pending} className="h-auto shrink-0 whitespace-normal rounded-xl py-3">
          <FileCheck2 className="size-4" />{pending ? "正在生成报告…" : "生成医疗级智能诊断报告"}
        </Button>
      </div>
      {error && <StatusNotice tone="error">{error}</StatusNotice>}
      {result && (
        <section className="space-y-4" aria-live="polite">
          <div className="rounded-xl bg-amber-50 p-3 text-amber-950">
            <strong>质量门{result.qualityGate.passed ? "通过" : "未通过"} · {result.qualityGate.score}/100</strong>
            <p>{result.reconstructionNote}</p>
            <p className="text-xs">{result.qualityGate.reasonCodes.join(" · ")}</p>
          </div>
          <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {([
              ["三维倾角 ROM", result.metrics.rom.value, "°"],
              ["峰值屈曲 P95", result.metrics.rom.peakFlexion, "°"],
              ["最低屈曲 P05", result.metrics.rom.minimumFlexion, "°"],
              ["完整屈伸", result.metrics.training.repetitions, " 次"],
            ] as const).map(([label, value, unit]) => (
              <div key={label} className="rounded-xl bg-slate-50 p-3">
                <dt className="text-xs text-slate-600">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{value === null ? "—" : value + unit}</dd>
              </div>
            ))}
          </dl>
          {movement && (
            <section className="space-y-3 rounded-xl bg-teal-50 p-3 text-teal-950">
              <h3 className="font-semibold">生活能力对照 · {movement.functionalMilestone.label}</h3>
              <p>{movement.functionalMilestone.everydayMeaning} 仅供幅度对照，活动安排请遵医嘱。</p>
              <dl className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {([
                  ["抗零偏全行程", movement.signedRomDeg, "°"],
                  ["平均峰值停留", movement.meanPeakHoldSeconds, " 秒"],
                  ["动作平稳度", movement.smoothnessScore, " / 100"],
                ] as const).map(([label, value, unit]) => (
                  <div key={label} className="min-w-0 rounded-lg bg-white p-2">
                    <dt className="text-xs">{label}</dt>
                    <dd className="text-lg font-semibold tabular-nums">{value == null ? "—" : value + unit}</dd>
                  </div>
                ))}
              </dl>
              {movement.zeroOffsetSuspect && (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-950">
                  先别担心，起点可能偏了约 {movement.zeroOffsetEstimatedDeg}°。全行程表示从伸到弯走过的角度，复测方法见下方提示。
                </p>
              )}
            </section>
          )}
          <h3 className="font-semibold">风险警告 · {result.metrics.risk.level}</h3>
          {result.metrics.warnings.map(w => (
            <p className="rounded-xl bg-orange-50 p-3 text-orange-950" key={w.code}>
              <strong>{w.title} · {w.severity}</strong> {w.evidence} {w.action}
            </p>
          ))}
          {!result.metrics.warnings.length && <p>未触发预警，仍需结合实际情况人工复核。</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <div><h3 className="font-semibold">临床监测解读</h3><p className="whitespace-pre-line">{result.analysis.report}</p></div>
            <div><h3 className="font-semibold">训练与复核建议</h3><p className="whitespace-pre-line">{result.analysis.recommendation}</p></div>
          </div>
          <p className="text-xs text-slate-500">解读来源 · {result.analysis.provider}</p>
        </section>
      )}
    </Card>
  );
}

function Replay({ device, start }: { device: Device; start: number }) {
  const { rows, axes } = device;
  const points = useMemo(() => {
    const step = Math.max(1, Math.ceil(rows.length / 400));
    return rows.filter((_, i) => i % step === 0 || i === rows.length - 1)
      .map(row => ({ ...row, time: (Date.parse(row.recordedAt) - start) / 1000 }));
  }, [rows, start]);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 break-all text-sm font-medium">{sides[axes.placement]} · {axes.deviceId}</figcaption>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={points}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e8edf2" />
          <XAxis dataKey="time" type="number" domain={["dataMin", "dataMax"]} unit="s" tick={{ fontSize: 11 }} minTickGap={28} />
          <YAxis width={42} tick={{ fontSize: 11 }} />
          <Tooltip labelFormatter={time => `任务时间 ${time} 秒`} />
          <Legend />
          {channels.map(({ label, angle, color }) => (
            <Line key={angle} type="linear" dataKey={angle} name={label + "°"} stroke={color}
              dot={points.length === 1} strokeWidth={2} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}

export default function EvidencePage() {
  const [rawInput, setRawInput] = useState("");
  const [evidence, setEvidence] = useState<LocalEvidencePackage | null>(null);
  const [importVersion, setImportVersion] = useState(0);
  const [reviews, setReviews] = useState<Record<string, EvidenceReview>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => evidence ? summarizeEvidencePackage(evidence) : null, [evidence]);
  const loopComplete = evidence ? isEvidenceLoopComplete(evidence, reviews) : false;
  const [side, setSide] = useState<keyof typeof sides>("ALL");
  const devices = useMemo(() => evidenceDiagnostics(evidence?.samples ?? []), [evidence]);
  const visible = devices.filter(d => side === "ALL" || d.axes.placement === side);
  const metricCards: Array<{ label: string; value: number; unit: string; icon: LucideIcon }> = summary && evidence ? [
    { label: "任务时长", value: summary.durationSeconds, unit: "秒", icon: Activity },
    { label: "真实样本", value: summary.sampleCount, unit: "条", icon: FileCheck2 },
    { label: "实际采样率", value: summary.samplingRateHz, unit: "Hz", icon: Gauge },
    { label: "最大加速度", value: summary.maximumAccelerationG, unit: "g", icon: AlertTriangle },
    { label: "最大角速度", value: summary.maximumAngularVelocityDps, unit: "°/s", icon: Gauge },
    {
      label: "待处理事件",
      value: evidence.events.filter((event) => event.requiresAction && reviews[event.id]?.status !== "RESOLVED").length,
      unit: "项",
      icon: ShieldCheck,
    },
  ] : [];

  function acceptPackage(input: unknown) {
    try {
      const parsed = parseLocalEvidencePackage(input);
      setEvidence(parsed);
      setImportVersion(v => v + 1);
      setSide("ALL");
      setReviews(loadReviews(parsed.session.id));
      setNotes({});
      setError(null);
    } catch (parseError) {
      setEvidence(null);
      setError(parseError instanceof Error ? `证据包校验失败：${parseError.message}` : "证据包校验失败");
    }
  }

  function parseText() {
    try {
      acceptPackage(JSON.parse(rawInput));
    } catch {
      setEvidence(null);
      setError("JSON 格式无效，请确认文件完整且没有被截断。");
    }
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setRawInput(text);
    try {
      acceptPackage(JSON.parse(text));
    } catch {
      setEvidence(null);
      setError("无法读取该 JSON 文件。");
    }
  }

  function updateReview(eventId: string, status: EvidenceReview["status"]) {
    if (!evidence) return;
    const next = {
      ...reviews,
      [eventId]: {
        eventId,
        status,
        note: notes[eventId]?.trim() ?? reviews[eventId]?.note ?? "",
        updatedAt: new Date().toISOString(),
      },
    };
    setReviews(next);
    saveReviews(evidence.session.id, next);
  }

  function exportReview() {
    if (!evidence) return;
    downloadJson(
      `${evidence.session.id}-review.json`,
      createReviewedEvidenceReport(evidence, reviews),
    );
  }

  return (
    <main className="min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-10 md:pb-10 md:pt-6">
      <section className="mx-auto max-w-7xl space-y-4 md:space-y-5">
        {/* 移动端：极简 Apple 顶栏 */}
        <header className="md:hidden">
          <Link href="/browse" className="-ml-1 inline-flex items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70">
            <ChevronLeft className="size-4.5" />
            浏览
          </Link>
          <div className="mt-1 flex items-center justify-between gap-2">
            <h1 className="text-[1.75rem] font-bold tracking-tight text-[#1C1C1E]">训练记录与回放</h1>
            {evidence ? (
              <Badge variant={loopComplete ? "success" : "warning"}>{loopComplete ? "已完成" : "待处置"}</Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-[0.8125rem] text-[#636366]">导入 Android 导出的本地证据包，在本机回放并核对异常</p>
        </header>

        {/* 桌面与平板：保留原顶栏 */}
        <header className="hidden rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-6 shadow-e2 md:block">
          <Badge variant="success" className="gap-2 px-3 py-1 text-sm">
            <FileCheck2 className="size-4" />
            本地回放与按需分析
          </Badge>
          <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-3xl font-medium text-[#12211c] md:text-4xl">真实硬件任务回放与事件处置</h1>
              <p className="mt-3 max-w-3xl leading-7 text-slate-600">
                在本机回放姿态、核验采样质量、确认异常并导出处理报告。仅在点击生成智能诊断报告时上传证据包。
              </p>
            </div>
            {evidence ? (
              <div className="flex flex-wrap gap-2">
                <Badge variant="success">HARDWARE</Badge>
                <Badge variant={loopComplete ? "success" : "warning"}>{loopComplete ? "闭环已完成" : "待完成处置"}</Badge>
              </div>
            ) : null}
          </div>
        </header>

        {error ? <StatusNotice tone="error">{error}</StatusNotice> : null}

        <section className="grid gap-3.5 md:gap-5 lg:grid-cols-[0.8fr_1.2fr]" aria-label="导入证据包">
          <Card className="rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:border-[var(--hairline)] md:shadow-e2">
            <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
              <CardTitle className="flex items-center gap-2 text-base text-[#1C1C1E] md:text-xl md:text-[#12211c]">
                <Upload className="size-4.5 text-[#007AFF] md:size-5 md:text-emerald-700" />
                选择 Android 证据包
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 p-4 pt-2 md:space-y-4 md:p-6 md:pt-2">
              <label className="flex min-h-20 cursor-pointer flex-col items-center justify-center rounded-[14px] border border-dashed border-[#C7C7CC] bg-[#F9F9FB] px-4 py-3 text-center transition-colors active:bg-[#F2F2F7] md:min-h-32 md:rounded-none md:border-2 md:border-[var(--hairline-strong)] md:bg-[#fdfbf7] md:hover:border-emerald-600">
                <Upload className="size-5 text-[#007AFF] md:size-7 md:text-emerald-700" />
                <span className="mt-1.5 text-sm font-semibold text-[#1C1C1E] md:mt-3 md:text-base md:font-medium md:text-[#12211c]">打开 JSON 证据包</span>
                <span className="mt-0.5 text-xs text-[#8E8E93] md:mt-1 md:text-slate-500">仅接受 tka-local-evidence/v1</span>
                <input
                  className="sr-only"
                  type="file"
                  accept="application/json,.json"
                  onChange={(event) => void importFile(event.target.files?.[0])}
                />
              </label>
              <p className="hidden text-xs leading-5 text-slate-500 md:block">文件必须声明 HARDWARE 来源、BT50 型号，且样本/事件数量必须与清单一致。</p>
            </CardContent>
          </Card>

          <Card className="rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:border-[var(--hairline)] md:shadow-e2">
            <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
              <CardTitle className="text-base text-[#1C1C1E] md:text-xl md:text-[#12211c]">粘贴 JSON</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-4 pt-2 md:p-6 md:pt-2">
              <Textarea
                aria-label="证据包 JSON"
                value={rawInput}
                onChange={(event) => setRawInput(event.target.value)}
                placeholder="也可以在这里粘贴 Android 导出的完整 JSON"
                className="min-h-24 rounded-[12px] font-mono text-xs md:min-h-32 md:rounded-md"
              />
              <div className="flex flex-wrap gap-2">
                <Button onClick={parseText} disabled={!rawInput.trim()} className="rounded-full md:rounded-lg">
                  <FileCheck2 className="size-4" />
                  校验证据包
                </Button>
                <Button variant="outline" onClick={() => { setRawInput(""); setEvidence(null); setError(null); }} className="rounded-full md:rounded-lg">
                  <RotateCcw className="size-4" />
                  清空
                </Button>
              </div>
            </CardContent>
          </Card>
        </section>

        {!evidence || !summary ? (
          <div className="flex min-h-28 flex-col items-center justify-center rounded-[20px] bg-white px-5 py-6 text-center shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:min-h-64 md:rounded-none md:border md:border-[var(--hairline)] md:shadow-e1">
            <FileCheck2 className="size-7 text-[#C7C7CC] md:size-10 md:text-slate-300" />
            <h2 className="mt-2.5 text-base font-semibold text-[#1C1C1E] md:mt-4 md:text-xl md:font-medium md:text-[#12211c]">等待真实任务证据包</h2>
            <p className="mt-1 max-w-xl text-xs leading-5 text-[#8E8E93] md:mt-2 md:text-sm md:leading-6 md:text-slate-500">在 Android 连接 BT50 结束任务后，点击“导出最近证据包”导入此处。</p>
          </div>
        ) : (
          <>
            <section className="space-y-4" aria-labelledby="evidence-summary-title">
              <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
                <div>
                  <p className="break-all text-sm font-medium text-emerald-700">任务 {evidence.session.id}</p>
                  <h2 id="evidence-summary-title" className="mt-1 text-2xl font-medium text-[#12211c]">采集结果</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {evidence.session.sensorModel} · {evidence.session.appVersion} · {formatTime(evidence.session.startedAt)}
                  </p>
                </div>
                <Badge variant={evidence.session.status === "COMPLETED" ? "success" : "warning"}>{evidence.session.status}</Badge>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
                {metricCards.map((item) => (
                  <Card key={item.label} className="border-[var(--hairline)] bg-white shadow-e2">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-500">{item.label}</p>
                        <item.icon className="size-4 text-emerald-700" />
                      </div>
                      <p className="mt-3 text-2xl font-semibold tabular-nums text-[#12211c]">
                        {item.value} <span className="text-sm text-slate-400">{item.unit}</span>
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>

            <section className="space-y-3" aria-labelledby="device-health-title">
              <div>
                <h2 id="device-health-title" className="text-xl font-semibold">设备健康与佩戴轴向体检</h2>
                <p className="mt-1 text-sm text-slate-600">仅供核对设备和佩戴方向，不参与临床判定。陀螺能量为零时，占比显示为“—”。</p>
              </div>
              <div className="rounded-xl bg-white p-4 text-sm">
                <strong>洁净三维倾角 ROM · {devices[0]?.cleanGravityTiltRomDeg == null ? "—" : devices[0].cleanGravityTiltRomDeg.toFixed(1) + "°"}</strong>
                <p className="text-slate-600">双设备配对，剔除坏帧，按零偏为 0 估算。</p>
                {devices[0]?.slipEvents.map(event => (
                  <p key={event.placement + event.recordedAt} className="mt-2 rounded-lg bg-amber-50 p-3 text-amber-900">
                    {formatTime(event.recordedAt)} · {event.placement === "THIGH" ? "大腿" : "小腿"}传感器疑似滑落。测角已在首次冲击前 300 毫秒截断，请核对佩戴并重新归零。
                  </p>
                ))}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {devices.map(device => <DeviceHealth key={device.key} device={device} />)}
                {!devices.length && <p>暂无设备样本</p>}
              </div>
            </section>

            <DiagnosisCard key={importVersion} evidence={evidence} />

            <Card className="rounded-[22px] border-0 bg-white p-4 shadow-sm md:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">姿态回放</h2>
                <div role="group" aria-label="回放侧别" className="flex rounded-xl bg-[#F2F2F7] p-1">
                  {(["ALL", "THIGH", "SHANK"] as const).map(value => (
                    <button key={value} type="button" aria-pressed={side === value} onClick={() => setSide(value)}
                      className="min-h-10 rounded-lg px-2 text-xs font-medium aria-pressed:bg-white aria-pressed:shadow-sm md:px-4 md:text-sm">
                      {sides[value]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-[repeat(auto-fit,minmax(420px,1fr))]">
                {visible.map(device => <Replay key={device.key} device={device} start={Date.parse(evidence.session.startedAt)} />)}
                {!visible.length && <p className="text-sm text-slate-600">暂无匹配的姿态样本</p>}
              </div>
            </Card>

            <section className="space-y-3" aria-labelledby="event-review-title">
              <div>
                <p className="text-sm font-medium text-emerald-700">处理闭环</p>
                <h2 id="event-review-title" className="mt-1 text-2xl font-medium text-[#12211c]">异常事件确认</h2>
              </div>
              {evidence.events.map((event) => {
                const review = reviews[event.id];
                const status = review?.status ?? event.status;
                return (
                  <Card key={event.id} className="border-[var(--hairline)] bg-white shadow-e2">
                    <CardContent className="grid gap-4 p-5 lg:grid-cols-[1fr_0.8fr]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={event.severity === "HIGH" ? "destructive" : event.severity === "WATCH" ? "warning" : "outline"}>{event.severity}</Badge>
                          <Badge variant={status === "RESOLVED" ? "success" : "outline"}>{status}</Badge>
                          {event.requiresAction ? <Badge variant="warning">需要处理</Badge> : null}
                        </div>
                        <h3 className="mt-3 text-lg font-medium text-[#12211c]">{event.title}</h3>
                        <p className="mt-1 text-sm text-slate-500">{formatTime(event.occurredAt)} · {event.type}</p>
                        <p className="mt-3 text-sm leading-6 text-slate-700">{event.evidence}</p>
                      </div>
                      <div className="space-y-3">
                        <Textarea
                          aria-label={`${event.title}处理说明`}
                          value={notes[event.id] ?? review?.note ?? ""}
                          onChange={(change) => setNotes((current) => ({ ...current, [event.id]: change.target.value }))}
                          placeholder="填写核验结果或处理说明"
                          className="min-h-24"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" onClick={() => updateReview(event.id, "ACKNOWLEDGED")}>确认收到</Button>
                          <Button onClick={() => updateReview(event.id, "RESOLVED")} disabled={event.requiresAction && !(notes[event.id]?.trim() || review?.note?.trim())}>
                            <CheckCircle2 className="size-4" />
                            标记已处理
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </section>

            <section className={`border px-5 py-5 shadow-e1 ${loopComplete ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    {loopComplete ? <ShieldCheck className="size-6 text-emerald-700" /> : <AlertTriangle className="size-6 text-amber-700" />}
                    <h2 className="text-xl font-medium text-[#12211c]">{loopComplete ? "本次任务闭环完成" : "仍有事件待处理"}</h2>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {loopComplete ? "任务已正常结束，所有需处理事件均有处理记录。" : "完成所有需处理事件并填写说明后，才能生成闭环完成状态。"}
                  </p>
                </div>
                <Button onClick={exportReview}>
                  <Download className="size-4" />
                  导出处理报告
                </Button>
              </div>
            </section>
          </>
        )}
      </section>
    </main>
  );
}
