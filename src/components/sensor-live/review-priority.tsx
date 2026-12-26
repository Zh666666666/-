import { AlertTriangle, Calculator, ShieldAlert, ShieldCheck } from "lucide-react";

import type { RehabMetrics } from "@/lib/rehab-metrics";
import { Badge } from "@/components/ui/badge";
import { CardContent, CardHeader } from "@/components/ui/card";
import { DetailCard, DetailTitle } from "./detail-card";
import { formatNumber, riskLabel, riskVariant } from "./display";

export function ReviewPriority({ metrics, stable, familySafetyTitle, familySafetyDetail }: {
  metrics: RehabMetrics | null;
  stable: boolean;
  familySafetyTitle: string;
  familySafetyDetail: string;
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 md:gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <DetailCard>
          <CardHeader>
            <DetailTitle>
              <ShieldAlert className="size-5 text-amber-700" />
              关注优先级计算链路
            </DetailTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="border-l-4 border-[#2f6076] bg-[#fdfbf7] rounded-xl px-3 py-2.5 md:rounded-none md:px-4 md:py-3">
              <p className="text-xs font-medium text-[#2f6076]">1 · 基础输入</p>
              <p className="mt-1 text-sm leading-6 text-slate-700">
                匹配帧 {metrics?.dataQuality.synchronizedPairs ?? 0} 对；P95 屈曲 {formatNumber(metrics?.rom.peakFlexion)}°；P05 {formatNumber(metrics?.rom.minimumFlexion)}°；近期趋势 {formatNumber(metrics?.trend.changeDegrees)}°；疼痛只读取最近一次人工填写记录。
              </p>
            </div>
            <div className={`border-l-4 rounded-xl px-3 py-2.5 md:rounded-none md:px-4 md:py-3 ${metrics?.clinicalEligible ? "border-emerald-600 bg-emerald-50" : "border-amber-500 bg-amber-50"}`}>
              <p className="text-xs font-medium text-slate-700">2 · 质量门</p>
              <p className="mt-1 text-sm leading-6 text-slate-700">
                Q={metrics?.dataQuality.score ?? 0}；同时检查真实来源、校准设备、200ms 配对、观察时长、连续性、动作合理性和完整周期。{metrics?.clinicalEligible ? "已通过，可以继续计算。" : "任一条件未通过，关注优先级保持为空。"}
              </p>
            </div>
            <div className="border-l-4 border-amber-500 bg-amber-50 rounded-xl px-3 py-2.5 md:rounded-none md:px-4 md:py-3">
              <p className="text-xs font-medium text-amber-900">3 · 风险加分</p>
              {(metrics?.risk.factors.length ?? 0) > 0 ? metrics?.risk.factors.map((factor) => (
                <div key={factor.name} className="mt-2 flex items-center justify-between gap-3 text-sm">
                  <span className="text-slate-700">{factor.name}：{factor.evidence}</span>
                  <span className="shrink-0 font-mono font-medium text-amber-800">+{factor.points}</span>
                </div>
              )) : <p className="mt-1 text-sm text-slate-600">{metrics?.clinicalEligible ? "没有加分项。" : "等待质量门通过。"}</p>}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-4 border-l-4 border-[#12211c] bg-slate-50 rounded-xl px-3 py-2.5 md:rounded-none md:px-4 md:py-3">
              <div>
                <p className="text-xs font-medium text-[#12211c]">4 · 复核优先级与动作</p>
                <p className="mt-1 text-4xl font-semibold tabular-nums text-[#12211c]">
                  {typeof metrics?.risk.score === "number" ? metrics.risk.score : "--"}
                  <span className="ml-1 text-base text-slate-400">/100</span>
                </p>
              </div>
              <Badge variant={metrics ? riskVariant(metrics.risk.level) : "outline"} className="px-3 py-1">
                {metrics ? riskLabel(metrics.risk.level) : "等待计算"}
              </Badge>
            </div>
            <p className="text-xs leading-5 text-slate-500">该分数只是“先看谁”的复核优先级，不是并发症概率或医学严重程度；任何提示都必须结合患者主诉与人工确认。</p>
          </CardContent>
        </DetailCard>

        <DetailCard>
          <CardHeader>
            <DetailTitle>
              <AlertTriangle className="size-5 text-red-600" />
              当前预警
            </DetailTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(metrics?.warnings.length ?? 0) > 0 ? metrics?.warnings.map((warning) => (
              <div key={warning.code} className="border-l-4 border-amber-500 bg-amber-50 rounded-xl px-3 py-2.5 md:rounded-none md:px-4 md:py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-amber-950">{warning.title}</p>
                  <Badge variant={warning.severity === "HIGH" ? "destructive" : "warning"}>{warning.severity}</Badge>
                  {warning.requiresHumanConfirmation ? <Badge variant="outline">需人工确认</Badge> : null}
                </div>
                <p className="mt-2 text-sm leading-6 text-amber-950">{warning.evidence}</p>
                <p className="mt-1 text-sm font-semibold leading-6 text-slate-700">处置：{warning.action}</p>
              </div>
            )) : !stable ? (
              <div className="flex min-h-36 flex-col items-center justify-center text-center">
                <ShieldAlert className="size-8 text-amber-700" />
                <p className="mt-3 font-medium text-[#12211c]">{familySafetyTitle}</p>
                <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">{familySafetyDetail}</p>
              </div>
            ) : (
              <div className="flex min-h-36 flex-col items-center justify-center text-center">
                <ShieldCheck className="size-8 text-emerald-700" />
                <p className="mt-3 font-medium text-[#12211c]">{familySafetyTitle}</p>
                <p className="mt-1 text-sm text-slate-500">仍需结合家人感受和护士评估；明显疼痛或肿胀时请暂停。</p>
              </div>
            )}
          </CardContent>
        </DetailCard>
      </div>

      <DetailCard>
        <CardHeader>
          <DetailTitle>
            <Calculator className="size-5 text-emerald-700" />
            公式与安全边界
          </DetailTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm leading-6 lg:grid-cols-2">
          <div className="space-y-3">
            {[metrics?.rom.formula, metrics?.training.formula, metrics?.trend.formula, metrics?.risk.formula]
              .filter(Boolean)
              .map((formula) => <p key={formula} className="border-l-2 border-emerald-600 pl-3 text-slate-700">{formula}</p>)}
          </div>
          <div className="space-y-2 rounded-xl bg-slate-50 md:rounded-none p-4">
            {(metrics?.safetyBoundary ?? ["等待评估引擎返回数据边界。"]).map((boundary) => (
              <p key={boundary} className="flex gap-2 text-slate-600">
                <span className="font-medium text-amber-700">•</span>
                <span>{boundary}</span>
              </p>
            ))}
          </div>
        </CardContent>
      </DetailCard>
    </>
  );
}
