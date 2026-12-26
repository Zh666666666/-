import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { formatTime, type NursingRecordItem, type PatientSummary } from "@/lib/rehab";
import { actionTypeLabel } from "@/components/nurse/nurse-templates";

export function ReceiptSummary({ records }: {
  records: NursingRecordItem[];
}) {
  return (
    <p className="text-sm font-medium text-[#3c6552]">
      近期指导回执 · 当前列表 {records.length} 条，未读 {records.filter(record => !record.readAt).length} 条
    </p>
  );
}

export function NursingRecordCard({ record, patients }: {
  record: NursingRecordItem;
  patients: PatientSummary[];
}) {
  const patient = patients.find((item) => item.id === record.patientId);

  return (
    <Dialog>
      <div className="rounded-xl border border-[var(--hairline)] bg-white/72 p-4 max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:px-0 max-md:py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-[#12211c]">{patient?.name ?? "未知患者"}</p>
              <Badge className="bg-[#e2ede6] text-[#3c6552]">{actionTypeLabel(record.actionType)}</Badge>
              {record.readAt ? (
                <Badge className="bg-emerald-50 text-emerald-800 whitespace-normal">
                  家属已读 <time dateTime={record.readAt}>{new Date(record.readAt).toLocaleString("zh-CN", { hour12: false })}</time>
                </Badge>
              ) : <Badge className="bg-amber-50 text-amber-900">未读待确认</Badge>}
              {record.soap ? <Badge className="bg-[#fbf1dd] text-[#6f4c1c]">SOAP</Badge> : null}
            </div>
            <p className="mt-1 text-xs text-[#576860]">{record.nurseName} · {formatTime(record.createdAt)}</p>
          </div>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline" className="border-[var(--hairline-strong)] bg-white/85 text-[#12211c] hover:bg-white hover:text-[#12211c]">
              <Eye className="size-4" />
              详情
            </Button>
          </DialogTrigger>
        </div>
        <Separator className="my-3 bg-[#e5dbc9]" />
        <p className="text-sm leading-6 text-[#4d5c53]">{record.guidance}</p>
        {record.notes ? <p className="mt-2 rounded-2xl bg-[#fcf4e4] px-3 py-2 text-xs leading-6 whitespace-pre-line text-[#576860]">{record.notes}</p> : null}
      </div>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <Badge className="w-fit bg-sky-600 text-white">{patient?.name ?? "未知患者"} · {actionTypeLabel(record.actionType)}</Badge>
          <DialogTitle>护理记录详情</DialogTitle>
          <DialogDescription>{record.nurseName} 于 {new Date(record.createdAt).toLocaleString("zh-CN")} 记录</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-medium text-slate-500">家属端指导摘要</p>
            <p className="mt-2 text-base leading-7 text-slate-800">{record.guidance}</p>
          </section>
          {record.soap ? (
            <section className="grid gap-3 md:grid-cols-2">
              <SoapDetail label="S 主观资料" value={record.soap.subjective} />
              <SoapDetail label="O 客观资料" value={record.soap.objective} />
              <SoapDetail label="A 护理评估" value={record.soap.assessment} />
              <SoapDetail label="P 护理计划" value={record.soap.plan} />
            </section>
          ) : null}
          {record.notes ? <p className="rounded-2xl bg-sky-50 px-4 py-3 text-sm leading-6 whitespace-pre-line text-sky-900">交接备注：{record.notes}</p> : null}
          {record.nextFollowUp ? <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">下次随访：{new Date(record.nextFollowUp).toLocaleString("zh-CN")}</p> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SoapDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-e1">
      <p className="text-sm font-semibold text-sky-700">{label}</p>
      <p className="mt-2 text-sm leading-7 text-slate-700">{value || "未填写"}</p>
    </div>
  );
}
