import { useState, type Dispatch, type SetStateAction } from "react";
import { ClipboardCheck, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { type PatientSummary } from "@/lib/rehab";
import { type SoapDraft, commonNursingDiagnoses } from "@/components/nurse/nurse-templates";

import { ClinicalFill, PrescriptionPanel } from "./nurse-records-panel";

export function SoapRecordDialog({ pending, selectedPatient, draft, setDraft, saving, message, onSubmit }: {
  selectedPatient: PatientSummary | null;
  draft: SoapDraft;
  setDraft: Dispatch<SetStateAction<SoapDraft>>;
  pending?: string;
  saving: boolean;
  message: string | null;
  onSubmit: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  function update(key: keyof SoapDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="w-full" disabled={!selectedPatient}>
          <ClipboardCheck className="size-5" />
          新建 SOAP 护理记录
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <Badge className="w-fit bg-sky-600 text-white">{selectedPatient?.name ?? "未选择患者"}</Badge>
          <DialogTitle>结构化 SOAP 护理记录</DialogTitle>
          <DialogDescription>按 Subjective、Objective、Assessment、Plan 完整记录护理评估，便于交接班查看患者感受、客观数据、护理判断和照护计划。</DialogDescription>
        </DialogHeader>

        <div className="grid min-w-0 gap-4">
          <fieldset disabled={saving || !!pending} className="grid min-w-0 gap-4">
          {selectedPatient && <ClinicalFill loading={loading} setLoading={setLoading} patient={selectedPatient} setDraft={setDraft} />}
          <div className="grid gap-3 md:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium text-slate-700">
              护理类型
              <select className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none" value={draft.actionType} onChange={(event) => update("actionType", event.target.value)}>
                <option value="REMOTE_GUIDANCE">远程指导</option>
                <option value="REHAB_ADJUSTMENT">康复调整</option>
                <option value="HOME_VISIT">上门护理</option>
                <option value="PHONE_CALL">电话随访</option>
                <option value="MEDICATION_REMINDER">用药提醒</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm font-medium text-slate-700">
              下次随访
              <Input type="datetime-local" value={draft.nextFollowUp} onChange={(event) => update("nextFollowUp", event.target.value)} />
            </label>
          </div>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            常见护理诊断
            <select className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none" value={draft.diagnosis} onChange={(event) => update("diagnosis", event.target.value)}>
              <option value="">请按评估结果选择</option>
              {commonNursingDiagnoses.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <span className="text-xs font-medium text-slate-500">保存后会把护理诊断写入 A 项，方便交接班继续查看。</span>
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            护理指导摘要
            <Textarea value={draft.guidance} onChange={(event) => update("guidance", event.target.value)} placeholder="写给家属端可直接阅读的指导摘要：先安抚，再说明做法和停止条件" />
          </label>

          <div className="grid gap-3 md:grid-cols-2">
            <SoapField label="S 主观资料" value={draft.subjective} onChange={(value) => update("subjective", value)} />
            <SoapField label="O 客观资料" value={draft.objective} onChange={(value) => update("objective", value)} />
            <SoapField label="A 护理评估" value={draft.assessment} onChange={(value) => update("assessment", value)} />
            <SoapField label="P 护理计划" value={draft.plan} onChange={(value) => update("plan", value)} />
          </div>

          {selectedPatient && <PrescriptionPanel patient={selectedPatient} setDraft={setDraft} rx={draft.prescription} />}
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            交接备注
            <Input value={draft.notes} onChange={(event) => update("notes", event.target.value)} placeholder="可选：交接班、家属沟通、照护压力或情绪观察备注" />
          </label>

          </fieldset>
          {message ? <p role="status" className="rounded-2xl bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-800">{message}</p> : null}
          <Button size="lg" variant="elder" onClick={onSubmit} disabled={loading || saving || !selectedPatient}>
            <FileText className="size-5" />
            {saving ? "正在保存" : pending === "target" ? "仅重试档案目标更新" : pending ? "重试处方下发" : "保存 SOAP 记录"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SoapField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-2 text-sm font-medium text-slate-700">
      {label}
      <Textarea className="min-h-28" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
