import Link from "next/link";
import { type ReactNode } from "react";
import { ClipboardCheck, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  daysAfterSurgery,
  formatTime,
  type AlertItem,
  type DashboardData,
  type KneeDataPoint,
  type NursingRecordItem,
  type PatientSummary,
} from "@/lib/rehab";
import { cn } from "@/lib/utils";
import { actionTypeLabel } from "@/components/nurse/nurse-templates";

export function PatientDetailDialog({ patient, records, alerts, nursingRecords, aiAnalyses }: {
  patient: PatientSummary;
  records: KneeDataPoint[];
  alerts: AlertItem[];
  nursingRecords: NursingRecordItem[];
  aiAnalyses: DashboardData["aiAnalyses"];
}) {
  const latest = records.at(-1) ?? null;
  const openAlerts = alerts.filter((alert) => alert.status !== "RESOLVED");

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="mt-3 w-full border-[var(--hairline-strong)] bg-white/85 text-[#12211c] hover:bg-white hover:text-[#12211c]">
          <Eye className="size-4" />
          查看患者详情
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <Badge className="w-fit bg-sky-600 text-white">{patient.medicalRecordNo}</Badge>
          <DialogTitle>{patient.name} · 术后第 {daysAfterSurgery(patient.surgeryDate)} 天</DialogTitle>
        <DialogDescription>{patient.roomNumber ?? "居家随访"} · 目标屈曲 {patient.targetFlexion}° · 风险等级 {patient.riskLevel}</DialogDescription>
        <Button asChild variant="outline"><Link href={`/nurse/patients/${encodeURIComponent(patient.id)}/summary`}>门诊复诊摘要单</Link></Button>
        <Button asChild variant="outline" className="w-fit"><Link href={`/nurse/patients/${encodeURIComponent(patient.id)}`}><ClipboardCheck className="size-4" />查看并编辑完整患者档案</Link></Button>
        </DialogHeader>
        <div className="grid gap-4">
          <section className="grid gap-3 md:grid-cols-4">
            <DetailMetric label="最新屈曲" value={latest ? `${latest.flexionAngle.toFixed(0)}°` : "--"} danger={(latest?.flexionAngle ?? 100) < 78} />
            <DetailMetric label="训练频次" value={latest?.activityFrequency != null ? `${latest.activityFrequency} 次` : "--"} danger={latest?.activityFrequency != null && latest.activityFrequency < 6} />
            <DetailMetric label="训练时长" value={latest?.activityDuration != null ? `${latest.activityDuration} 分` : "--"} danger={latest?.activityDuration != null && latest.activityDuration < 18} />
            <DetailMetric label="开放预警" value={`${openAlerts.length}`} danger={openAlerts.length > 0} />
          </section>
          <section className="grid gap-4 lg:grid-cols-3">
            <DetailList title="最近采集" empty="暂无采集数据">
              {records.slice(-5).reverse().map((record) => (
                <p key={record.id} className="rounded-2xl bg-slate-50 px-3 py-2 text-sm text-slate-700">{formatTime(record.recordedAt)} · 屈曲 {record.flexionAngle.toFixed(0)}° · 疼痛 {record.source === "MANUAL" && record.painScore != null ? record.painScore + "/10" : "未填"}</p>
              ))}
            </DetailList>
            <DetailList title="预警历史" empty="暂无预警">
              {alerts.slice(0, 5).map((alert) => (
                <p key={alert.id} className={cn("rounded-2xl px-3 py-2 text-sm", alert.status === "RESOLVED" ? "bg-emerald-50 text-emerald-800 whitespace-normal" : "bg-red-50 text-red-800")}>{alert.status === "RESOLVED" ? "已处理" : "处理中"} · {alert.title}</p>
              ))}
            </DetailList>
            <DetailList title="护理与评估" empty="暂无护理记录">
              {nursingRecords.slice(0, 3).map((record) => (
                <p key={record.id} className="rounded-2xl bg-sky-50 px-3 py-2 text-sm leading-6 text-sky-900">{actionTypeLabel(record.actionType)} · {record.guidance}</p>
              ))}
              {aiAnalyses.slice(0, 2).map((analysis) => (
                <p key={analysis.id} className="rounded-2xl bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900">评估 · {analysis.recommendation}</p>
              ))}
            </DetailList>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DetailMetric({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-4", danger ? "border-red-200 bg-red-50 text-red-800" : "border-slate-200 bg-slate-50 text-slate-800")}>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="tabular mt-2 text-3xl font-semibold tracking-tight">{value}</p>
    </div>
  );
}

function DetailList({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  const hasItems = Array.isArray(children) ? children.some(Boolean) : Boolean(children);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-e1">
      <p className="mb-3 text-sm font-semibold text-slate-700">{title}</p>
      <div className="grid gap-2">{hasItems ? children : <p className="rounded-2xl bg-slate-50 px-3 py-2 text-sm text-slate-500">{empty}</p>}</div>
    </div>
  );
}
