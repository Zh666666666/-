"use client";

import { RecoveryCurveChart } from "@/components/recovery-curve-chart";
import Link from "next/link";
import { Activity, BatteryCharging, CheckCircle2, HeartPulse, Radio } from "lucide-react";

import { ManualTrainingRecord } from "@/components/manual-training-record";
import { MetricEducationDialog, type MetricEducationKey } from "@/components/metric-education-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { formatTime, type AlertItem, type KneeDataPoint, type PatientSummary } from "@/lib/rehab";
import { cn } from "@/lib/utils";
import { darkPanelClass, panelClass, quietPanelClass } from "./family-constants";

type Props = {
  patient: PatientSummary | null;
  isDemoMode: boolean;
  hardwareOnline: boolean;
  stateLabel: string;
  flexionLabel: string;
  flexionDisplay: string;
  fallbackRecord: KneeDataPoint | null;
  extension: number;
  frequency: number | null | undefined;
  duration: number | null | undefined;
  battery: number | null;
  recentRecords: KneeDataPoint[];
  onManualSaved: (record: KneeDataPoint, alert: AlertItem | null) => void;
};

export function FamilyDataPanel({
  patient,
  isDemoMode,
  hardwareOnline,
  stateLabel,
  flexionLabel,
  flexionDisplay,
  fallbackRecord,
  extension,
  frequency,
  duration,
  battery,
  recentRecords,
  onManualSaved,
}: Props) {
  return (
    <div className="family-view-enter grid gap-4 md:gap-5 lg:grid-cols-[1.1fr_0.9fr]">
      {patient && <div className="min-w-0 lg:col-span-2">
        <RecoveryCurveChart key={patient.id} patient={patient} records={recentRecords} />
      </div>}
      <Card className={cn(panelClass, "overflow-hidden")}>
        <CardHeader className="p-4 pb-2 md:p-6 md:pb-2">
          <p className="hidden text-xs font-semibold uppercase tracking-[0.22em] text-[#8f6427] md:block">Brace Data</p>
          <CardTitle className="display-md text-lg md:mt-2 md:text-2xl">数据趋势与设备同步</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-2 md:space-y-6 md:p-6 md:pt-2">
          <div className="grid gap-3 md:grid-cols-2 md:gap-4">
            <div className={cn(darkPanelClass, "p-4 md:p-5")}>
              <div className="flex items-center justify-between text-xs text-[#b6c6bc] md:text-sm">
                <span>同步状态</span>
                <Radio className="size-4 text-[#ddb474] md:size-5" />
              </div>
              <div className="mt-4 flex items-center gap-3 md:mt-8 md:gap-4">
                <span className={`sync-dot size-3.5 rounded-full shadow-e3 md:size-5 ${hardwareOnline ? "bg-emerald-300 shadow-emerald-300/50" : "bg-amber-300 shadow-amber-300/40"}`} />
                <p className="text-xl font-semibold tracking-tight md:text-3xl">{stateLabel}</p>
              </div>
              <p className="mt-2.5 text-xs leading-5 text-[#b6c6bc] md:mt-4 md:text-base md:leading-7">
                {patient ? `${patient.name}，${patient.age} 岁，${patient.roomNumber ?? "居家康复"}` : "正在读取家人信息"}
              </p>
            </div>

            <MetricEducationDialog metric="flexion">
              <button className={cn(quietPanelClass, "p-4 text-left transition-all md:p-6 md:hover:-translate-y-0.5 md:hover:bg-white md:hover:shadow-e3")}>
                <div className="flex items-center justify-between text-xs text-[#576860] md:text-sm">
                  <span>{flexionLabel}</span>
                  <Activity className="size-4 text-[#497a62] md:size-5" />
                </div>
                <p className="tabular mt-2.5 text-4xl font-bold tracking-normal text-[#3c6552] md:mt-5 md:text-6xl md:font-semibold">{flexionDisplay}</p>
                <p className="mt-2 text-xs leading-5 text-[#576860] md:mt-3 md:text-base md:leading-7">
                  目标角度 {patient?.targetFlexion ?? 110}°，点击查看康复科普。
                </p>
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
        <CardHeader className="flex flex-row items-start justify-between gap-3 p-4 pb-2 md:p-6 md:pb-3">
          <div>
            <p className="hidden text-xs font-semibold text-[#8f6427] md:block">测量记录</p>
            <CardTitle className="display-md text-lg md:mt-2 md:text-2xl">最近训练记录</CardTitle>
          </div>
          {patient ? (
            <Button asChild size="sm" variant="outline" className="rounded-full md:rounded-lg">
              <Link href={`/sensor-live?patientId=${encodeURIComponent(patient.id)}`}>
                <Radio className="size-4" />实时原始帧
              </Link>
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-2 md:p-6 md:pt-2">
          {patient && !isDemoMode ? (
            <ManualTrainingRecord key={patient.id} patientId={patient.id} onSaved={onManualSaved} />
          ) : null}
          {recentRecords.length === 0 ? (
            <p className="rounded-[16px] bg-[#F9F9FB] p-4 text-sm text-[#636366] md:rounded-xl md:bg-white/70 md:p-5 md:text-[#576860]">
              等待第一条智能护膝数据。
            </p>
          ) : (
            recentRecords.slice(0, 5).map((record) => (
              <div key={record.id} className="rounded-[16px] border border-black/[0.05] bg-[#F9F9FB] p-3.5 md:rounded-xl md:border-[var(--hairline)] md:bg-white/70 md:p-4 md:shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-[#12211c] md:text-lg">{formatTime(record.recordedAt)}</p>
                    <p className="mt-0.5 text-xs text-[#636366] md:mt-1 md:text-sm md:text-[#576860]">
                      来源：{record.source === "HARDWARE" ? "真实设备测量" : record.source === "MANUAL" ? "人工记录" : record.source === "DEMO" ? "演示数据" : "智能护具"}
                    </p>
                  </div>
                  <Badge variant={record.flexionAngle < 78 ? "destructive" : "success"}>{record.flexionAngle.toFixed(0)}°</Badge>
                </div>
                <Separator className="my-2.5 bg-[#E5E5EA] md:my-3 md:bg-[#e5dbc9]" />
                <div className="grid grid-cols-3 gap-2 text-center text-xs md:text-sm">
                  <span className="rounded-xl bg-[#e2ede6] px-2 py-1.5 text-[#3c6552] md:rounded-2xl md:py-2">频次 {record.activityFrequency ?? "--"}</span>
                  <span className="rounded-xl bg-[#f2ebdf] px-2 py-1.5 text-[#2f6076] md:rounded-2xl md:py-2">时长 {record.activityDuration == null ? "--" : `${record.activityDuration}m`}</span>
                  <span className="rounded-xl bg-[#fbf1dd] px-2 py-1.5 text-[#6f4c1c] md:rounded-2xl md:py-2">疼痛 {record.source === "MANUAL" && record.painScore != null ? `${record.painScore}/10` : "未填"}</span>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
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
