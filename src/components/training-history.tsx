"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowLeft, CheckCircle2, ChevronLeft, Clock3, Database, ShieldQuestion } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Summary = {
  status?: "NORMAL" | "NEEDS_ATTENTION" | "INSUFFICIENT_DATA";
  metrics?: {
    dataQuality: { score: number; synchronizedPairs: number; reasonCodes: string[] };
    rom: { value: number | null; peakFlexion: number | null };
    training: { repetitions: number | null; activeDurationSeconds: number | null };
    warnings: Array<{ title: string; evidence: string; action: string; code: string }>;
  };
};

type Session = {
  id: string;
  patientName: string;
  status: "COMPLETED" | "ABORTED";
  startedAt: string;
  endedAt: string | null;
  sampleCount: number;
  summary: Summary | null;
  analysis: { report?: string; recommendation?: string; confidence?: number; status?: string } | null;
};

const labels = {
  NORMAL: { text: "本次未触发复核提醒", className: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 },
  NEEDS_ATTENTION: { text: "本次需要关注", className: "bg-amber-100 text-amber-900", icon: AlertTriangle },
  INSUFFICIENT_DATA: { text: "本次数据不足", className: "bg-slate-100 text-slate-700", icon: ShieldQuestion },
};

export function TrainingHistory({ role, summaryId }: { summaryId?: string | null; role: "family" | "nurse" }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [professional, setProfessional] = useState(false);
  const [status, setStatus] = useState<"loading" | "failed" | "ready">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/sensor-sessions", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Training history unavailable");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Invalid training history");
        if (controller.signal.aborted) return;
        setSessions(data);
        setStatus("ready");
      } catch {
        if (!controller.signal.aborted) setStatus("failed");
      }
    }
    load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <main className="min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-10 md:pb-10 md:pt-5">
      <section className="mx-auto max-w-6xl space-y-4 md:space-y-5">
        {/* 移动端：极简 Apple 顶栏 + 原生分段切换 */}
        <header className="space-y-3 md:hidden">
          <div>
            <Link href="/browse" className="-ml-1 inline-flex items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70">
              <ChevronLeft className="size-4.5" />
              浏览
            </Link>
            <h1 className="mt-1 text-[1.75rem] font-bold tracking-tight text-[#1C1C1E]">历史趋势</h1>
            <p className="mt-0.5 text-xs text-[#8E8E93]">近 15 天训练摘要，逐帧数据 72 小时自动清理</p>
          </div>
          <div className="grid grid-cols-2 gap-0.5 rounded-[12px] bg-[#E5E5EA]/75 p-1">
            <button
              type="button"
              onClick={() => setProfessional(false)}
              className={`rounded-[9px] py-1.5 text-[0.8125rem] font-medium transition-all ${!professional ? "bg-white text-[#1C1C1E] shadow-[0_1px_3px_rgba(0,0,0,0.08)]" : "text-[#636366]"}`}
            >
              易懂结果
            </button>
            <button
              type="button"
              onClick={() => setProfessional(true)}
              className={`rounded-[9px] py-1.5 text-[0.8125rem] font-medium transition-all ${professional ? "bg-white text-[#1C1C1E] shadow-[0_1px_3px_rgba(0,0,0,0.08)]" : "text-[#636366]"}`}
            >
              专业详情
            </button>
          </div>
        </header>

        {/* 桌面与平板：保留原顶栏 */}
        <header className="hidden flex-col gap-4 border-b border-slate-200 bg-white p-5 md:flex md:flex-row md:items-center md:justify-between">
          <div>
            <Button asChild variant="ghost" size="sm"><Link href={role === "family" ? "/family" : "/nurse"}><ArrowLeft className="size-4" />返回工作台</Link></Button>
            <h1 className="display-md mt-3 text-[1.75rem]">近 15 天训练记录</h1>
            <p className="mt-2 text-sm text-slate-600">摘要和异常证据保存 15 天；逐帧原始数据保存 72 小时后自动清理。</p>
          </div>
          <div className="inline-flex border border-slate-200 bg-white p-1">
            <Button size="sm" variant={!professional ? "default" : "ghost"} onClick={() => setProfessional(false)}>易懂结果</Button>
            <Button size="sm" variant={professional ? "default" : "ghost"} onClick={() => setProfessional(true)}>专业详情</Button>
          </div>
        </header>

        {summaryId && <Button asChild variant="outline"><Link href={`/nurse/patients/${encodeURIComponent(summaryId)}/summary`}>门诊复诊摘要单</Link></Button>}
        {status === "loading" ? <p role="status" className="rounded-[20px] bg-white p-6 text-center text-sm text-[#8E8E93] md:rounded-none md:p-8 md:text-slate-500">正在读取训练记录...</p> : null}
        {status === "failed" && (
          <div role="alert" className="space-y-3 rounded-[20px] bg-white p-6 text-center md:rounded-none md:p-8">
            <p className="text-sm">训练记录加载失败，请重试。</p>
            <Button size="sm" onClick={() => { setStatus("loading"); setAttempt(value => value + 1); }}>重试</Button>
          </div>
        )}
        {status === "ready" && sessions.length === 0 && (
          <section className="rounded-[20px] bg-white px-5 py-8 text-center shadow-sm md:p-10">
            <Activity className="mx-auto size-8 text-[#007AFF]" />
            <h2 className="mt-3 text-lg font-semibold">还没有已结束的训练</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#636366]">
              在实时监测中结束训练后，可在这里查看训练记录。已有本地证据包？也可以导入查看。
            </p>
            <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild><Link href="/sensor-live">前往实时监测</Link></Button>
              <Button asChild variant="outline"><Link href="/evidence">导入本地证据包</Link></Button>
            </div>
          </section>
        )}

        <div className="grid gap-3 md:gap-4">
          {sessions.map((session) => {
            const state = session.status === "ABORTED" && session.summary?.status === "NORMAL"
              ? "INSUFFICIENT_DATA" : session.summary?.status ?? "INSUFFICIENT_DATA";
            const presentation = labels[state];
            const Icon = presentation.icon;
            const metrics = session.summary?.metrics;
            const duration = session.endedAt ? Math.max(0, Math.round((new Date(session.endedAt).getTime() - new Date(session.startedAt).getTime()) / 1000)) : null;
            return (
              <article key={session.id} className="rounded-[22px] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-none md:border md:border-slate-200 md:p-5 md:shadow-e1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold md:rounded-none md:px-3 md:py-1 md:text-sm ${presentation.className}`}><Icon className="size-3.5 md:size-4" />{presentation.text}</div>
                    <h2 className="mt-2 text-base font-semibold text-[#1C1C1E] md:mt-3 md:text-xl">{session.patientName} · {new Date(session.startedAt).toLocaleString("zh-CN")}</h2>
                    <p className="mt-1 flex flex-wrap gap-3 text-xs text-[#8E8E93] md:gap-4 md:text-sm md:text-slate-500"><span><Clock3 className="mr-1 inline size-3.5 md:size-4" />{duration ?? "--"} 秒</span><span><Database className="mr-1 inline size-3.5 md:size-4" />{session.sampleCount} 帧</span></p>
                  </div>
                  <Badge variant={session.status === "COMPLETED" ? "success" : "warning"} className="shrink-0">{session.status === "COMPLETED" ? "已完成" : "已中止"}</Badge>
                </div>

                {!professional ? (
                  <div className="mt-3 grid gap-2 md:mt-5 md:grid-cols-2 md:gap-3">
                    <div className="rounded-[14px] bg-[#F9F9FB] p-3 md:rounded-none md:bg-slate-50 md:p-4">
                      <p className="text-xs font-medium text-[#8E8E93] md:text-sm md:text-slate-500">系统怎么看</p>
                      <p className="mt-1 text-sm leading-6 md:mt-2 md:leading-7">{state === "INSUFFICIENT_DATA" ? "本次数据不够完整，暂时不能判断训练表现；这不代表身体出现异常。" : state === "NORMAL" ? "本次没有发现需要优先处理的问题。" : "本次发现需要家属或护士留意的情况。"}</p>
                    </div>
                    <div className="rounded-[14px] bg-[#F9F9FB] p-3 md:rounded-none md:bg-slate-50 md:p-4">
                      <p className="text-xs font-medium text-[#8E8E93] md:text-sm md:text-slate-500">接下来怎么做</p>
                      <p className="mt-1 text-sm leading-6 md:mt-2 md:leading-7">{state === "NEEDS_ATTENTION" ? "查看本次提示；若伴随疼痛、肿胀或跌倒，请联系护士。" : state === "INSUFFICIENT_DATA" ? "检查两只传感器是否连接、位置是否正确，再自然完成一次训练。" : "按原计划训练，并留意身体感受。"}</p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2 md:mt-5 md:gap-3 lg:grid-cols-5">
                    {[
                      ["活动范围", metrics?.rom.value, "°"],
                      ["最深弯曲", metrics?.rom.peakFlexion, "°"],
                      ["完整屈伸", metrics?.training.repetitions, " 次"],
                      ["有效时间", metrics?.training.activeDurationSeconds, " 秒"],
                      ["数据质量", metrics?.dataQuality.score, " 分"],
                    ].map(([label, value, suffix]) => <div key={String(label)} className="rounded-[12px] bg-[#F9F9FB] p-3 md:rounded-none md:border-l-2 md:border-emerald-600 md:bg-slate-50"><p className="text-xs font-medium text-[#8E8E93] md:text-slate-500">{label}</p><p className="mt-1 text-lg font-bold tabular-nums md:mt-2 md:text-xl md:font-semibold">{typeof value === "number" ? value : "--"}{suffix}</p></div>)}
                    {(metrics?.warnings ?? []).map((warning) => <div key={warning.code} className="col-span-2 lg:col-span-5 rounded-[12px] border-l-4 border-amber-500 bg-amber-50 p-3 md:rounded-none"><p className="font-medium">{warning.title}</p><p className="mt-1 text-sm">{warning.evidence}</p><p className="mt-1 text-sm font-semibold">建议：{warning.action}</p></div>)}
                    {session.analysis ? <div className="col-span-2 lg:col-span-5 rounded-[12px] bg-[#F9F9FB] p-3 md:rounded-none md:border-l-2 md:border-slate-400 md:bg-slate-50"><p className="font-medium">智能解读 · {session.analysis.status ?? "待标注"}</p><p className="mt-1 text-sm">{session.analysis.report}</p><p className="mt-1 text-sm">建议：{session.analysis.recommendation}</p></div> : null}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
