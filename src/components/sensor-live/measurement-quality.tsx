import type { ReactNode } from "react";
import { Activity, Calculator, Gauge, RefreshCw, ShieldAlert, ShieldCheck, Timer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CardContent, CardHeader } from "@/components/ui/card";
import { DetailCard, DetailTitle } from "./detail-card";
import { formatLatency, formatNumber, qualityReasonLabel, riskLabel, riskVariant, sourceLabels } from "./display";
import type { LiveSnapshot } from "./live-snapshot";

export function MeasurementQuality({ live, realtimeQualified, onlineCount, clinicalReady, children }: {
  live: LiveSnapshot | null;
  realtimeQualified: boolean;
  onlineCount: number;
  clinicalReady: boolean;
  children: ReactNode;
}) {
  const latest = live?.latest;
  const metrics = live?.metrics;
  const dualActive = onlineCount === 2;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:gap-4 md:grid-cols-4">
        <DetailCard>
          <CardContent className="space-y-1 p-3.5 md:space-y-2 md:p-5">
            <p className="text-sm font-semibold text-slate-500">传感器模式</p>
            <p className="text-xl font-semibold md:text-2xl text-[#12211c]">{realtimeQualified ? "双路在线" : dualActive ? "等待配对" : onlineCount ? "单路实时" : "等待更新"}</p>
            <p className="text-xs text-slate-500">{realtimeQualified ? "大腿和小腿均在更新" : "暂不能用作双路实时判断"}</p>
          </CardContent>
        </DetailCard>
        <DetailCard>
          <CardContent className="space-y-1 p-3.5 md:space-y-2 md:p-5">
            <p className="text-sm font-semibold text-slate-500">{realtimeQualified ? "网关估算角度（预览）" : "最近读数（非实时）"}</p>
            <p className="text-xl font-semibold md:text-2xl text-[#12211c]">{formatNumber(latest?.flexionAngle)}°</p>
            <p className="text-xs text-slate-500">
              {latest?.clinicalEligible ? "双路估算，未验证逐帧精度" : "仅供核对原始读数"}
            </p>
          </CardContent>
        </DetailCard>
        <DetailCard>
          <CardContent className="space-y-1 p-3.5 md:space-y-2 md:p-5">
            <p className="text-sm font-semibold text-slate-500">缓存样本</p>
            <p className="text-xl font-semibold md:text-2xl text-[#12211c]">{live?.sampleCount ?? 0}</p>
            <p className="text-xs text-slate-500">来源 {sourceLabels[latest?.source ?? ""] ?? "等待上传"}</p>
          </CardContent>
        </DetailCard>
        <DetailCard>
          <CardContent className="space-y-1 p-3.5 md:space-y-2 md:p-5">
            <p className="text-sm font-semibold text-slate-500">10 秒聚合点</p>
            <p className="text-xl font-semibold md:text-2xl text-[#12211c]">{live?.clinicalRecords.length ?? 0}</p>
            <p className="text-xs text-slate-500">{clinicalReady ? "当前质量门已通过" : "当前质量门未通过"}</p>
          </CardContent>
        </DetailCard>
      </div>

      {!metrics?.clinicalEligible ? (
        <div className="flex items-start gap-3 border border-amber-200 bg-amber-50 rounded-xl px-3 py-2.5 md:rounded-lg md:px-4 md:py-3 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 size-5 shrink-0" />
          <p>
            暂时无法评估。请确认两只设备都在更新并已正确佩戴。下方保留最近读数供核对，不代表当前训练结论。
          </p>
        </div>
      ) : null}

      <section className="space-y-3 md:space-y-4" aria-labelledby="rehab-metrics-title">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-medium text-emerald-700">实时评估引擎</p>
            <h2 id="rehab-metrics-title" className="mt-1 text-lg font-semibold md:text-2xl md:font-medium text-[#12211c]">训练测量、质量门与复核提示</h2>
          </div>
          {metrics ? (
            <div className="flex items-center gap-2">
              <Badge variant={metrics.provenance === "HARDWARE" ? "success" : "warning"}>
                {metrics.provenance === "HARDWARE" ? "真实硬件数据" : metrics.provenance === "DEMO" ? "演示数据" : "混合/未知来源"}
              </Badge>
              <Badge variant={riskVariant(metrics.risk.level)}>{riskLabel(metrics.risk.level)}</Badge>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-6">
          {[
            { label: "活动范围（ROM）", value: metrics?.rom.value, suffix: "°", note: "P95 - P05", icon: Calculator },
            { label: "峰值屈曲", value: metrics?.rom.peakFlexion, suffix: "°", note: `目标 ${metrics?.rom.targetFlexion ?? "--"}°`, icon: Gauge },
            { label: "距完全伸直", value: metrics?.rom.extensionDeficit, suffix: "°", note: "校准后越接近 0 越好", icon: Activity },
            { label: "完整屈伸", value: metrics?.training.repetitions, suffix: " 次", note: `${formatNumber(metrics?.training.cadencePerMinute)} 次/分`, icon: RefreshCw },
            { label: "有效活动", value: metrics?.training.activeDurationSeconds, suffix: " 秒", note: "排除静止与长断帧", icon: Timer },
            { label: "数据质量", value: metrics?.dataQuality.score, suffix: " 分", note: `${metrics?.dataQuality.synchronizedPairs ?? 0} 对匹配帧`, icon: ShieldCheck },
          ].map((item) => (
            <DetailCard key={item.label}>
              <CardContent className="p-3.5 md:p-4">
                <div className="flex items-center justify-between gap-2 text-slate-500">
                  <p className="text-sm font-semibold">{item.label}</p>
                  <item.icon className="size-4 text-emerald-700" />
                </div>
                <p className="mt-1 md:mt-3 text-xl font-semibold md:text-2xl tabular-nums text-[#12211c]">
                  {typeof item.value === "number" ? formatNumber(item.value, Number.isInteger(item.value) ? 0 : 1) : "--"}
                  <span className="ml-1 text-sm font-medium text-slate-500">{item.suffix}</span>
                </p>
                <p className="mt-2 text-xs text-slate-500">{item.note}</p>
              </CardContent>
            </DetailCard>
          ))}
        </div>

        <DetailCard>
          <CardHeader>
            <DetailTitle>
              <ShieldCheck className="size-5 text-emerald-700" />
              测量质量诊断
            </DetailTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-6">
              {[
                ["匹配帧对", `${metrics?.dataQuality.synchronizedPairs ?? 0} 对`],
                ["收帧时间差 P95", formatLatency(metrics?.dataQuality.pairGapP95Ms)],
                ["连续观察", `${formatNumber(metrics?.dataQuality.observationSeconds)} 秒`],
                ["采样连续性", `${formatNumber(metrics?.dataQuality.samplingRegularityPercent, 0)}%`],
                ["动作合理性", `${formatNumber(metrics?.dataQuality.motionPlausibilityPercent, 0)}%`],
                ["校准匹配", metrics?.dataQuality.calibrationStatus ?? "--"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-slate-50 px-3 py-3">
                  <p className="text-xs font-semibold text-slate-500">{label}</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#12211c]">{value}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-sm text-slate-600">
              手机收到两路数据的时间接近，不代表两只设备同时采样。网关置信值不是角度准确率。
            </p>
            {(metrics?.dataQuality.reasonCodes.length ?? 0) > 0 ? (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 font-mono text-xs leading-5 text-amber-900">
                暂不生成训练结论：{metrics?.dataQuality.reasonCodes.map(qualityReasonLabel).join("；")}
              </p>
            ) : <p className="mt-3 text-sm font-semibold text-emerald-700">{metrics?.clinicalEligible ? "本次记录通过数据质量核对。" : "等待足够的测量数据。"}</p>}
          </CardContent>
        </DetailCard>
        {children}
      </section>
    </>
  );
}
