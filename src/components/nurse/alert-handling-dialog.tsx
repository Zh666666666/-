import { useState } from "react";
import { CalendarClock, ClipboardCheck, Clock3, Home, MessageSquareText, SendHorizontal, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { type AlertItem, type PatientSummary } from "@/lib/rehab";
import { cn } from "@/lib/utils";
import { defaultExpectedTime } from "@/components/nurse/nurse-templates";

type AlertHandlingAction = "REMOTE_GUIDANCE" | "PERSONALIZED_ADVICE" | "HOME_VISIT" | "RESOLVE_ONLY";

type NursingAssessmentDraft = {
  subjective: string;
  objective: string;
  diagnosis: string;
  measures: string;
  evaluation: string;
};

export type AlertHandlingPayload = {
  confirmedAuthentic: boolean;
  action: AlertHandlingAction;
  guidance: string;
  notes: string;
  expectedTime: string;
  assessment: NursingAssessmentDraft;
};

function defaultAlertAssessment(alert: AlertItem): NursingAssessmentDraft {
  return {
    subjective: "",
    objective: `${alert.title}：${alert.message}`,
    diagnosis: "",
    measures: "",
    evaluation: "",
  };
}

function actionLabel(action: AlertHandlingAction) {
  if (action === "REMOTE_GUIDANCE") {
    return "立即远程指导";
  }

  if (action === "PERSONALIZED_ADVICE") {
    return "个性化康复建议";
  }

  if (action === "HOME_VISIT") {
    return "预约上门护理";
  }

  return "标记为已处理";
}

function AssessmentField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="grid gap-2 text-sm font-medium text-slate-700">
      {label}
      <Textarea className="min-h-24" maxLength={2000} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}

export function AlertHandlingDialog({ alert, patient, onSubmit }: {
  alert: AlertItem;
  patient: PatientSummary | null;
  onSubmit: (alert: AlertItem, payload: AlertHandlingPayload) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<AlertHandlingAction>("REMOTE_GUIDANCE");
  const [guidance, setGuidance] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmedAuthentic, setConfirmedAuthentic] = useState(false);
  const [assessment, setAssessment] = useState(() => defaultAlertAssessment(alert));
  const [expectedTime, setExpectedTime] = useState(defaultExpectedTime);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectAction(nextAction: AlertHandlingAction) {
    setAction(nextAction);
    setConfirmedAuthentic(false);
    setError(null);
  }

  async function submit() {
    if (saving || !confirmedAuthentic) return;
    if (!guidance.trim() || !notes.trim()) {
      setError("请填写处理内容和处理记录。");
      return;
    }

    if (!Object.values(assessment).every((value) => value.trim().length > 0)) {
      setError("请完善结构化护理评估的五个项目。");
      return;
    }

    if (action === "HOME_VISIT" && !(Date.parse(expectedTime) > Date.now())) {
      setError("请选择未来的上门护理预约时间。");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      await onSubmit(alert, { confirmedAuthentic, action, guidance, notes, expectedTime, assessment });
      setOpen(false);
    } catch (error) {
      setConfirmedAuthentic(false);
      setError(error instanceof Error && !(error instanceof TypeError) ? error.message : "网络异常，请刷新核对处置结果。");
    } finally {
      setSaving(false);
    }
  }

  const actions: { value: AlertHandlingAction; label: string; helper: string; icon: typeof Video }[] = [
    { value: "REMOTE_GUIDANCE", label: "立即远程指导", helper: "先安抚再指导，生成护理记录", icon: Video },
    { value: "PERSONALIZED_ADVICE", label: "发送康复建议", helper: "写清今天做法和停止条件", icon: MessageSquareText },
    { value: "HOME_VISIT", label: "预约上门护理", helper: "现场评估并指导家庭照护", icon: Home },
    { value: "RESOLVE_ONLY", label: "填写处理记录", helper: "记录解释、安抚和关闭原因", icon: ClipboardCheck },
  ];

  return (
    <Dialog open={open} onOpenChange={next => {
      setOpen(next);
      setConfirmedAuthentic(false);
      setError(null);
    }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="border-[var(--hairline-strong)] bg-white/85 text-[#12211c] hover:bg-white hover:text-[#12211c]">
          处理
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <Badge variant="destructive" className="w-fit">{alert.severity} 预警处理</Badge>
          <DialogTitle>{alert.title}</DialogTitle>
          <DialogDescription>{patient?.name ?? "未知患者"} · {alert.message}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-5">
          <section className="grid gap-3 md:grid-cols-4">
            {actions.map((item) => {
              const Icon = item.icon;
              const active = action === item.value;

              return (
                <button
                  key={item.value}
                  className={cn("rounded-xl border p-4 text-left transition-all", active ? "border-sky-500 bg-sky-50 text-sky-950 shadow-e3 shadow-sky-100" : "border-slate-200 bg-white hover:border-sky-200 hover:bg-slate-50")}
                  type="button"
                  onClick={() => selectAction(item.value)}
                >
                  <Icon className={cn("size-6", active ? "text-sky-700" : "text-slate-500")} />
                  <p className="mt-3 font-medium">{item.label}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{item.helper}</p>
                </button>
              );
            })}
          </section>

          <section className="grid gap-3" onChange={() => setConfirmedAuthentic(false)}>
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">处理内容</p>
              <Textarea className="min-h-32" placeholder="填写本次给家属的实际护理指导" maxLength={action === "HOME_VISIT" ? 2000 : 4000} value={guidance} onChange={(event) => setGuidance(event.target.value)} />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">处理记录</p>
              <Textarea placeholder="如实记录沟通及处置经过" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-slate-700">结构化护理评估</p>
                <span className="text-xs font-semibold text-slate-500">S / O / A / M / E</span>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <AssessmentField label="S 主观资料" value={assessment.subjective} onChange={(value) => setAssessment((current) => ({ ...current, subjective: value }))} placeholder="家属反馈、疼痛感受、主观变化" />
                <AssessmentField label="O 客观资料" value={assessment.objective} onChange={(value) => setAssessment((current) => ({ ...current, objective: value }))} placeholder="体征、训练数据、设备状态" />
                <AssessmentField label="A 护理诊断" value={assessment.diagnosis} onChange={(value) => setAssessment((current) => ({ ...current, diagnosis: value }))} placeholder="如：术后疼痛、活动受限" />
                <AssessmentField label="M 护理措施" value={assessment.measures} onChange={(value) => setAssessment((current) => ({ ...current, measures: value }))} placeholder="本次指导、干预和护理措施" />
                <div className="md:col-span-2">
                  <AssessmentField label="E 效果评价" value={assessment.evaluation} onChange={(value) => setAssessment((current) => ({ ...current, evaluation: value }))} placeholder="记录实际反应，尚未观察到效果请注明待评估" />
                </div>
              </div>
            </div>
            {action === "HOME_VISIT" ? (
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
                  <CalendarClock className="size-4" />
                  预约上门时间（本地时间）
                </p>
                <Input type="datetime-local" value={expectedTime} onChange={(event) => setExpectedTime(event.target.value)} />
              </div>
            ) : null}
          </section>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
            <input type="checkbox" className="size-4" checked={confirmedAuthentic} disabled={saving}
              onChange={event => setConfirmedAuthentic(event.target.checked)} />
            我已核实以上记录基于真实评估与沟通
          </label>
          {error ? <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p> : null}

          <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 md:flex-row md:items-center md:justify-between">
            <p className="text-sm leading-6 text-slate-600">提交后会写入护理记录；如选择上门护理，会同步创建预约并关闭这条预警。</p>
            <Button size="lg" variant="elder" onClick={submit} disabled={saving || !confirmedAuthentic}>
              {saving ? <Clock3 className="size-5 animate-spin" /> : <SendHorizontal className="size-5" />}
              {saving ? "正在处理" : `提交：${actionLabel(action)}`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
