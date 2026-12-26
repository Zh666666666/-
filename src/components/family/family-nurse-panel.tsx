"use client";

import Link from "next/link";
import { AlertTriangle, FileText, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTime, type AiAnalysisItem, type AlertItem, type NursingRecordItem } from "@/lib/rehab";
import { cn } from "@/lib/utils";
import { panelClass } from "./family-constants";

type Props = {
  latestAnalysis: AiAnalysisItem | null;
  latestAlert: AlertItem | null;
  latestGuidance: NursingRecordItem | null;
};

export function FamilyNursePanel({ latestAnalysis, latestAlert, latestGuidance }: Props) {
  return (
    <div className="family-view-enter grid gap-4 md:gap-5 lg:grid-cols-2">
      <Card className={cn(panelClass, "md:bg-[#fcf4e4]")}>
        <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
          <p className="text-xs font-semibold text-[#8f6427]">分析与人工确认</p>
          <CardTitle className="mt-1 flex items-center gap-2 text-lg font-semibold tracking-normal md:mt-2 md:gap-3 md:text-3xl">
            <Sparkles className="size-5 text-[#8f6427] md:size-7" />
            护士评估
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-2 md:space-y-4 md:p-6 md:pt-2">
          {latestAnalysis ? (
            <div className="rounded-[16px] bg-[#F9F9FB] p-4 md:rounded-xl md:border md:border-[var(--hairline)] md:bg-white/72 md:p-5 md:shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge>系统初步分析 · 等待护士确认</Badge>
                <span className="text-xs text-[#636366] md:text-sm md:text-[#576860]">{formatTime(latestAnalysis.createdAt)}</span>
              </div>
              <p className="mt-3 text-sm leading-6 text-[#3A3A3C] md:mt-4 md:text-base md:leading-7 md:text-[#4d5c53]">{latestAnalysis.report}</p>
              <p className="mt-3 rounded-xl bg-[#fbf1dd] px-3.5 py-2.5 text-xs leading-6 text-[#6f4c1c] md:mt-4 md:px-4 md:py-3 md:text-sm md:leading-7">
                护士会先确认家人的疼痛、睡眠和情绪，再结合数据判断训练强度，不会只用一个角度评价恢复好坏。
              </p>
              <p className="mt-2.5 rounded-xl bg-[#e2ede6] px-3.5 py-2.5 text-sm font-semibold leading-6 text-[#3c6552] md:mt-3 md:px-4 md:py-3 md:text-base md:leading-7">
                {latestAnalysis.recommendation}
              </p>
            </div>
          ) : (
            <div className="rounded-[16px] border border-dashed border-[#D1D1D6] bg-[#F9F9FB] p-4 text-[#636366] md:rounded-xl md:border-[var(--hairline-strong)] md:bg-white/60 md:p-5 md:text-[#576860]">
              <p className="text-base font-medium text-[#1C1C1E] md:text-lg md:text-[#12211c]">等待护士评估</p>
              <p className="mt-1.5 text-sm leading-6 md:mt-2 md:leading-7">护士评估后，家属可在这里查看康复建议、注意事项和下一步安排。</p>
            </div>
          )}
          <Button asChild size="lg" variant="outline" className="w-full rounded-[14px] border-[var(--hairline-strong)] bg-white/70 text-[#12211c] hover:bg-white md:rounded-lg">
            <Link href="/family/guidance">查看全部指导建议</Link>
          </Button>
        </CardContent>
      </Card>

      <Card className={panelClass}>
        <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
          <p className="text-xs font-semibold text-[#8f6427]">护士处理记录</p>
          <CardTitle className="mt-1 flex items-center gap-2 text-lg font-semibold tracking-normal md:mt-2 md:gap-3 md:text-3xl">
            <FileText className="size-5 text-[#497a62] md:size-7" />
            护士处理动态
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-2 md:space-y-4 md:p-6 md:pt-2">
          {latestAlert ? (
            <div className="rounded-[16px] border border-red-200/80 bg-red-50 p-4 text-red-950 md:rounded-xl md:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant={latestAlert.status === "RESOLVED" ? "success" : "destructive"}>{latestAlert.status === "RESOLVED" ? "已处理" : "待护士处理"}</Badge>
                <span className="text-xs text-red-700 md:text-sm">{formatTime(latestAlert.createdAt)}</span>
              </div>
              <div className="mt-3 flex gap-3 md:mt-4">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" />
                <div>
                  <p className="font-medium">{latestAlert.title}</p>
                  <p className="mt-1.5 text-sm leading-6 text-red-800 md:mt-2">{latestAlert.message}</p>
                </div>
              </div>
            </div>
          ) : null}

          {latestGuidance ? (
            <div className="rounded-[16px] bg-[#F9F9FB] p-4 md:rounded-xl md:border md:border-[var(--hairline)] md:bg-white/70 md:p-5 md:shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="success">护士已同步处理建议</Badge>
                <span className="text-xs text-[#636366] md:text-sm md:text-[#576860]">{formatTime(latestGuidance.createdAt)}</span>
              </div>
              <p className="mt-3 text-sm font-semibold leading-6 text-[#1C1C1E] md:mt-4 md:text-base md:leading-7 md:text-[#12211c]">{latestGuidance.guidance}</p>
              {latestGuidance.notes ? (
                <p className="mt-2.5 rounded-xl bg-[#f2ebdf] px-3.5 py-2.5 text-xs leading-6 text-[#2f6076] md:mt-3 md:px-4 md:py-3 md:text-sm">
                  {latestGuidance.notes}
                </p>
              ) : null}
            </div>
          ) : null}

          {!latestAlert && !latestGuidance ? (
            <div className="rounded-[16px] border border-dashed border-[#D1D1D6] bg-[#F9F9FB] p-4 text-[#636366] md:rounded-xl md:border-[var(--hairline-strong)] md:bg-white/60 md:p-5 md:text-[#576860]">
              <p className="text-base font-medium text-[#1C1C1E] md:text-lg md:text-[#12211c]">暂无新的护士处理动态</p>
              <p className="mt-1.5 text-sm leading-6 md:mt-2 md:leading-7">暂时没有新的护士留言，这不代表身体一定没有问题。如有疼痛、肿胀或不放心，请暂停训练并预约护士一起看。</p>
            </div>
          ) : null}

          <Button asChild size="lg" className="w-full rounded-[14px] md:rounded-lg">
            <Link href="/appointments">预约护士一起判断</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
