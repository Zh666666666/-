"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCheck, ChevronLeft, Clock3, FileText, HeartHandshake, Radio, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { subscribeToSharedTables, removeRealtimeChannel } from "@/lib/realtime";
import { formatTime, type DashboardData, type NursingRecordItem } from "@/lib/rehab";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

async function fetchGuidanceRecords() {
  const response = await fetch("/api/dashboard", { cache: "no-store" });

  if (!response.ok) {
    throw new Error("Guidance request failed");
  }

  const dashboard = (await response.json()) as DashboardData;
  return dashboard.nursingRecords.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function SoapBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-black/[0.06] bg-[#F9F9FB] p-3 md:border-sky-100 md:bg-white md:p-4 md:shadow-e1">
      <p className="text-xs font-semibold text-[#007AFF] md:text-sm md:text-sky-700">{label}</p>
      <p className="mt-1 text-sm leading-6 text-slate-700 md:mt-2 md:leading-7">{value || "未填写"}</p>
    </div>
  );
}

const readingCareCards = [
  "读建议前，先告诉家人：护士看过数据了，我们不是自己瞎猜。",
  "做训练时，把目标拆小一点：先试一组，舒服再继续，不舒服就停下来。",
  "读完建议后，记下家人最担心的一句话，下次远程指导时直接告诉护士。",
];

export default function FamilyGuidancePage() {
  const [records, setRecords] = useState<NursingRecordItem[]>([]);
  const [filter, setFilter] = useState("ALL");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [readingId, setReadingId] = useState<string | null>(null);
  const [syncMode, setSyncMode] = useState<"realtime" | "polling" | "connecting">("connecting");

  async function refreshRecords() {
    try {
      setRecords(await fetchGuidanceRecords());
      setLoaded(true);
      setError("");
    } catch {
      setError("暂时无法获取最新指导，已显示的内容可能不是最新。请检查网络后重试。");
    }
  }

  useEffect(() => {
    refreshRecords();
  }, []);

  useEffect(() => {
    if (!supabase) {
      setSyncMode("polling");
      const timer = window.setInterval(refreshRecords, 3500);
      return () => window.clearInterval(timer);
    }

    const channel = subscribeToSharedTables("family-guidance", refreshRecords, ["profiles", "nursing_records", "alert_logs"], (status) => setSyncMode(status === "SUBSCRIBED" ? "realtime" : "connecting"));
    const fallbackTimer = window.setInterval(refreshRecords, 12000);

    return () => {
      window.clearInterval(fallbackTimer);
      removeRealtimeChannel(channel);
    };
  }, []);

  const filteredRecords = records.filter((record) => {
    if (filter === "UNREAD") {
      return !record.readAt;
    }

    if (filter === "SOAP") {
      return Boolean(record.soap);
    }

    if (filter === "REMOTE_GUIDANCE" || filter === "REHAB_ADJUSTMENT" || filter === "HOME_VISIT") {
      return record.actionType === filter;
    }

    return true;
  });
  const unreadCount = records.filter((record) => !record.readAt).length;

  async function markRead(id: string) {
    setReadingId(id);
    try {
      const response = await fetch(`/api/nursing-records/${id}`, { method: "PATCH" });
      if (!response.ok) throw new Error("Read confirmation failed");
      const record = (await response.json()) as NursingRecordItem;
      setRecords((current) => current.map((item) => (item.id === id ? record : item)));
      setError("");
    } catch {
      setError("阅读确认未保存，请重试；护士端暂时仍会显示未读。");
    } finally {
      setReadingId(null);
    }
  }

  const filterOptions = [
    ["ALL", "全部"],
    ["UNREAD", `未读 ${unreadCount}`],
    ["SOAP", "SOAP"],
    ["REMOTE_GUIDANCE", "远程指导"],
    ["REHAB_ADJUSTMENT", "康复调整"],
    ["HOME_VISIT", "上门护理"],
  ] as const;

  return (
    <main className="min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-10 md:pb-10 md:pt-6">
      <section className="mx-auto max-w-5xl space-y-4 md:space-y-6">
        {/* 移动端：极简 Apple 顶栏 + 紧凑横滑筛选胶囊（首屏直接看护士指导） */}
        <header className="space-y-3 md:hidden">
          <div>
            <Link href="/browse" className="-my-1.5 -ml-1 inline-flex min-h-11 items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70">
              <ChevronLeft className="size-4.5" />
              浏览
            </Link>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <h1 className="text-[1.75rem] font-bold tracking-tight text-[#1C1C1E]">护士指导</h1>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8E8E93]">
                <span className={cn("size-1.5 rounded-full", syncMode === "realtime" ? "bg-[#34C759]" : "bg-[#FF9500]")} />
                {syncMode === "realtime" ? "实时同步" : "定时同步"}
              </span>
            </div>
          </div>

          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5">
            {filterOptions.map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={cn(
                  "inline-flex min-h-9 shrink-0 items-center rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  filter === value
                    ? "bg-[#1C1C1E] text-white"
                    : "bg-white text-[#636366] shadow-[0_1px_2px_rgba(0,0,0,0.04)]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {/* 桌面与平板：保留完整顶栏与辅助卡片 */}
        <header className="hidden flex-col gap-4 rounded-2xl border border-[var(--hairline)] bg-white p-6 shadow-e2 md:flex lg:flex-row lg:items-center lg:justify-between">
          <div>
            <Badge variant={syncMode === "realtime" ? "success" : "warning"} className="gap-2 px-3 py-1 text-sm">
              <Radio className="size-4" />
              {syncMode === "realtime" ? "指导建议实时同步" : syncMode === "polling" ? "指导建议定时同步" : "正在连接同步通道"}
            </Badge>
            <h1 className="display-md mt-3 text-[2rem]">远程指导建议</h1>
            <p className="mt-2 max-w-2xl text-base leading-7 text-slate-600">护士端发送康复建议后会立即同步到这里，帮助家属明确今日训练节奏与暂停条件。</p>
          </div>
          <Button asChild size="lg" variant="outline">
            <Link href="/family">返回家属端</Link>
          </Button>
        </header>

        {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p>{error}</p><Button size="sm" variant="outline" onClick={refreshRecords}>重新获取指导</Button>
        </div> : null}

        <Card className="hidden border-[var(--hairline)] bg-gradient-to-br from-brass-100 via-white to-sage-50 md:block">
          <CardContent className="grid gap-4 p-6 md:grid-cols-[auto_1fr]">
            <div className="flex size-12 items-center justify-center rounded-xl bg-brass-200 text-brass-800">
              <HeartHandshake className="size-6" />
            </div>
            <div>
              <Badge variant="warning" className="w-fit">读给家人的照护话术</Badge>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                {readingCareCards.map((item) => (
                  <p key={item} className="rounded-xl bg-white/85 px-4 py-3 text-sm leading-6 text-slate-700 shadow-e1">{item}</p>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="hidden border-sky-100 bg-white/90 md:block">
          <CardContent className="grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center">
            <div className="flex flex-wrap gap-2">
              {filterOptions.map(([value, label]) => (
                <Button key={value} size="sm" variant={filter === value ? "elder" : "outline"} className="min-w-[5.25rem]" onClick={() => setFilter(value)}>{label}</Button>
              ))}
            </div>
            <p className="text-sm font-semibold text-slate-500">共 {filteredRecords.length} 条匹配记录</p>
          </CardContent>
        </Card>

        <div className="grid gap-3.5 md:gap-4">
          {!loaded ? <p role="status" className="rounded-[20px] bg-white p-6 text-center text-sm text-[#8E8E93]">{error ? "指导尚未加载成功。" : "正在获取护士指导…"}</p> : filteredRecords.length === 0 ? (
            <Card className="rounded-[20px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:border">
              <CardContent className="p-6 text-center text-sm text-[#8E8E93]">暂无匹配的远程指导记录。</CardContent>
            </Card>
          ) : (
            filteredRecords.map((record) => (
              <Card key={record.id} className="rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border">
                <CardHeader className="flex flex-row items-start justify-between gap-3 p-4 pb-2 md:p-6 md:pb-3">
                  <div className="min-w-0">
                    <CardTitle className="flex items-center gap-2 text-[1.0625rem] md:text-xl">
                      <FileText className="size-4.5 shrink-0 text-[#0F766E] md:size-6" />
                      {record.readAt ? "已读指导" : "新的指导建议"}
                    </CardTitle>
                    <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#8E8E93] md:text-sm">
                      <span className="inline-flex items-center gap-1"><UserRound className="size-3.5" />{record.nurseName}</span>
                      <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" />{formatTime(record.createdAt)}</span>
                    </p>
                  </div>
                  <Badge variant={record.readAt ? "success" : "destructive"} className="shrink-0">{record.readAt ? "已读" : "未读"}</Badge>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-2 md:space-y-4 md:p-6 md:pt-2">
                  <p className="rounded-[14px] bg-[#0F766E]/[0.06] p-3.5 text-[0.9375rem] leading-7 text-[#12211c] md:p-5 md:text-base md:leading-8">{record.guidance}</p>
                  {record.soap ? (
                    <div className="grid gap-2.5 md:grid-cols-2 md:gap-3">
                      <SoapBlock label="S 主观资料" value={record.soap.subjective} />
                      <SoapBlock label="O 客观资料" value={record.soap.objective} />
                      <SoapBlock label="A 护理评估" value={record.soap.assessment} />
                      <SoapBlock label="P 护理计划" value={record.soap.plan} />
                    </div>
                  ) : null}
                  {record.notes ? <p className="rounded-[12px] bg-[#F2F2F7]/80 px-3.5 py-2.5 text-xs leading-5 whitespace-pre-line text-[#636366] md:text-sm">护理备注：{record.notes}</p> : null}
                  <Separator className="bg-[#F2F2F7]" />
                  <div className="flex justify-end">
                    <Button size="sm" variant={record.readAt ? "secondary" : "elder"} disabled={Boolean(record.readAt) || readingId !== null} onClick={() => markRead(record.id)} className="rounded-full px-4 md:h-10">
                      <CheckCheck className="size-4" />
                      {record.readAt ? "已确认阅读" : readingId === record.id ? "正在确认…" : "标记为已读"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
