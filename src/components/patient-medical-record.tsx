"use client";

import { TcmSummary } from "./tcm-summary";
import { useTcmState } from "./use-tcm-state";

import Link from "next/link";
import { RecoveryCurveChart } from "@/components/recovery-curve-chart";
import { NurseSafetyCheck } from "@/components/nurse-safety-check";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronLeft, CheckCircle2, ClipboardList, FileText, RefreshCw, Save, ShieldCheck, Stethoscope, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { recordCompleteness, type PatientRecordInput } from "@/lib/patient-record";
import type { PatientSummary, UserRole } from "@/lib/rehab";

type Props = { role: UserRole; patientId?: string; backHref?: string; summaryHref?: string; standalone?: boolean };

function toDraft(patient: PatientSummary): PatientRecordInput {
  return {
    name: patient.name, gender: patient.gender, dateOfBirth: patient.dateOfBirth?.slice(0, 10) ?? null,
    ethnicity: patient.ethnicity, nativePlace: patient.nativePlace, nationality: patient.nationality,
    maritalStatus: patient.maritalStatus, occupation: patient.occupation, bloodType: patient.bloodType,
    phone: patient.phone, homeAddress: patient.homeAddress, emergencyContactName: patient.emergencyContactName,
    emergencyContactRelation: patient.emergencyContactRelation, emergencyContactPhone: patient.emergencyContactPhone,
    allergyStatus: patient.allergyStatus, allergyHistory: patient.allergyHistory,
    pastMedicalHistory: patient.pastMedicalHistory, surgicalHistory: patient.surgicalHistory,
    familyMedicalHistory: patient.familyMedicalHistory, medicationHistory: patient.medicationHistory,
    diagnosis: patient.diagnosis, surgeryDate: patient.surgeryDate.slice(0, 10), surgicalSide: patient.surgicalSide,
  };
}

function NurseTcmSummary({ id }: { id: string }) {
  const { state, error } = useTcmState(id);
  return <div className="rounded-2xl bg-white p-4 text-sm">
    {state ? <TcmSummary state={state} /> : error || "正在读取居家中医调护…"}
  </div>;
}

export function PatientMedicalRecord({ role, patientId, backHref, summaryHref, standalone = false }: Props) {
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [draft, setDraft] = useState<PatientRecordInput | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    let id = patientId;
    if (!id) {
      const response = await fetch("/api/patients", { cache: "no-store" });
      const patients = await response.json() as PatientSummary[];
      if (!response.ok) throw new Error("无法读取患者档案。");
      id = patients[0]?.id;
    }
    if (!id) { setPatient(null); setDraft(null); setLoaded(true); setError(null); return; }
    const response = await fetch(`/api/patients/${encodeURIComponent(id)}`, { cache: "no-store" });
    const data = await response.json() as PatientSummary & { error?: string };
    if (!response.ok) throw new Error(data.error ?? "无法读取患者档案。");
    setPatient(data);
    setLoaded(true);
    setError(null);
    if (!editing) setDraft(toDraft(data));
  }, [editing, patientId]);

  useEffect(() => {
    load().catch((cause) => setError(cause instanceof Error ? cause.message : "无法读取患者档案。"));
    const timer = window.setInterval(() => { if (!editing) load().catch(() => undefined); }, 5000);
    const onFocus = () => { if (!editing) load().catch(() => undefined); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [editing, load]);

  const completeness = useMemo(() => draft ? recordCompleteness(draft) : 0, [draft]);

  function update<Key extends keyof PatientRecordInput>(key: Key, value: PatientRecordInput[Key]) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
    setMessage(null); setError(null);
  }

  async function save() {
    if (!patient || !draft) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const response = await fetch(`/api/patients/${encodeURIComponent(patient.id)}`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(draft),
      });
      const data = await response.json() as PatientSummary & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "患者档案保存失败。");
      setPatient(data); setDraft(toDraft(data)); setEditing(false);
      setMessage("患者档案已保存，家属端和主管护士端将读取同一份最新资料。");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "患者档案保存失败。"); }
    finally { setBusy(false); }
  }

  const navigation = standalone && (
    <header className="flex min-h-11 items-center justify-between gap-2">
      {backHref ? (
        <Link href={backHref} className="inline-flex min-h-11 items-center text-[0.9375rem] font-medium text-[#0066CC] hover:underline">
          <ChevronLeft className="-ml-1 size-5" />返回
        </Link>
      ) : <span />}
      <h1 className="text-lg font-semibold text-[#1C1C1E]">患者档案</h1>
      {summaryHref ? (
        <Link
          href={summaryHref}
          className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[#0066CC]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#0066CC] shadow-sm transition hover:bg-blue-50 md:px-4 md:text-sm"
        >
          <FileText className="size-3.5 md:size-4" />
          门诊复诊摘要单
        </Link>
      ) : <span className="w-12" />}
    </header>
  );

  const layout = standalone
    ? "bg-[#F2F2F7] px-4 pb-2 pt-2 md:bg-canvas md:px-10 md:pt-5"
    : "bg-[#F2F2F7] md:bg-canvas";

  if (!patient || !draft) {
    return <section className={layout}>
      <div className="mx-auto max-w-5xl space-y-3">
        {navigation}
        <div role="status" className="flex items-center gap-3 rounded-[22px] bg-white p-5 text-sm text-[#636366]">
          {error ? <AlertTriangle className="size-5 text-amber-600" /> : loaded ? <ClipboardList className="size-5" /> : <RefreshCw className="size-5 animate-spin" />}
          {error ?? (loaded ? "尚未关联患者档案，请在下方创建或关联。" : "正在读取患者档案")}
        </div>
      </div>
    </section>;
  }

  const allergy = {
    PRESENT: ["有过敏史", "bg-red-100 text-red-800"],
    UNKNOWN: ["过敏史待确认", "bg-orange-100 text-orange-800"],
    NONE: ["明确无过敏史", "bg-green-100 text-green-800"],
  }[draft.allergyStatus];

  return <section className={layout}>
    <div className="mx-auto max-w-5xl space-y-3 md:space-y-4">
      {navigation}
      <header className="rounded-[22px] bg-white px-4 pb-4 pt-2 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <ClipboardList className="size-5 text-[#0066CC]" />{standalone ? "临床摘要" : "患者档案"}
          </h2>
          {editing ? <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" disabled={busy} onClick={() => {
              setDraft(toDraft(patient)); setError(null); setEditing(false);
            }}>取消</Button>
            <Button className="rounded-full bg-[#0066CC] hover:bg-blue-800" disabled={busy} onClick={save}>
              <Save />{busy ? "正在保存" : "保存并同步"}
            </Button>
          </div> : <Button variant="ghost" className="-mr-2 px-2 text-[#0066CC]" onClick={() => {
            setDraft(toDraft(patient)); setMessage(null); setEditing(true);
          }}>编辑患者档案</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-2xl font-bold [overflow-wrap:anywhere]">{draft.name || "姓名待填写"}</p>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${allergy[1]}`}>{allergy[0]}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#48484A] [overflow-wrap:anywhere]">
          <span>{{ LEFT: "左膝", RIGHT: "右膝", BILATERAL: "双膝" }[draft.surgicalSide]}手术 · {draft.surgeryDate || "日期待填写"}</span>
          <span>{patient.primaryNurseName ? `主管护士：${patient.primaryNurseName}` : "待绑定主管护士"}</span>
        </div>
        <div className="mt-3 flex items-center gap-3 text-xs tabular-nums text-[#636366]">
          <span>档案完整度 {completeness}%</span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#E5E5EA]">
            <div className="h-full rounded-full bg-[#007AFF]" style={{ width: `${completeness}%` }} />
          </div>
        </div>
      </header>
      {message ? <Notice success>{message}</Notice> : null}{error ? <Notice>{error}</Notice> : null}

      {role === "nurse" && <NurseSafetyCheck key={patient.id} patient={patient} />}

      {!editing ? <RecordDetails record={draft} /> : <>
        <RecordSection icon={UserRound} title="身份与基本信息" helper="用于确认患者身份和基础情况；当前不采集完整身份证号等高敏标识">
          <Field label="患者姓名" value={draft.name} onChange={(v) => update("name", v)} />
          <Select label="性别" value={draft.gender ?? ""} onChange={(v) => update("gender", v ? v as PatientRecordInput["gender"] : null)} options={[["", "未知"], ["MALE", "男"], ["FEMALE", "女"], ["OTHER", "其他"]]} />
          <Field label="出生日期" type="date" value={draft.dateOfBirth ?? ""} onChange={(v) => update("dateOfBirth", v || null)} />
          <Field label="民族" value={draft.ethnicity ?? ""} onChange={(v) => update("ethnicity", v || null)} placeholder="如：汉族" />
          <Field label="籍贯" value={draft.nativePlace ?? ""} onChange={(v) => update("nativePlace", v || null)} placeholder="省 / 市" />
          <Field label="国籍" value={draft.nationality ?? ""} onChange={(v) => update("nationality", v || null)} />
          <Field label="婚姻状况" value={draft.maritalStatus ?? ""} onChange={(v) => update("maritalStatus", v || null)} />
          <Field label="职业" value={draft.occupation ?? ""} onChange={(v) => update("occupation", v || null)} />
          <Field label="血型" value={draft.bloodType ?? ""} onChange={(v) => update("bloodType", v || null)} placeholder="未知 / A / B / AB / O" />
        </RecordSection>

        <RecordSection icon={ShieldCheck} title="联系方式与紧急联系人" helper="紧急联系人建议至少填写姓名与电话">
          <Field label="患者电话" value={draft.phone ?? ""} onChange={(v) => update("phone", v || null)} />
          <Field label="居住地址" value={draft.homeAddress ?? ""} onChange={(v) => update("homeAddress", v || null)} className="md:col-span-2" />
          <Field label="紧急联系人姓名" value={draft.emergencyContactName ?? ""} onChange={(v) => update("emergencyContactName", v || null)} />
          <Field label="与患者关系" value={draft.emergencyContactRelation ?? ""} onChange={(v) => update("emergencyContactRelation", v || null)} />
          <Field label="紧急联系人电话" value={draft.emergencyContactPhone ?? ""} onChange={(v) => update("emergencyContactPhone", v || null)} />
        </RecordSection>

        <RecordSection icon={AlertTriangle} title="过敏史与健康史" helper="“无”和“尚未确认”含义不同，请如实选择">
          <Select label="过敏情况" value={draft.allergyStatus} onChange={(v) => update("allergyStatus", v as PatientRecordInput["allergyStatus"])} options={[["UNKNOWN", "尚未确认"], ["NONE", "明确无过敏史"], ["PRESENT", "有过敏史"]]} />
          <Area label="过敏药物或物质" value={draft.allergyHistory ?? ""} disabled={draft.allergyStatus !== "PRESENT"} onChange={(v) => update("allergyHistory", v || null)} />
          <Area label="既往病史" value={draft.pastMedicalHistory ?? ""} onChange={(v) => update("pastMedicalHistory", v || null)} placeholder="如高血压、糖尿病、心血管疾病等" />
          <Area label="既往手术史" value={draft.surgicalHistory ?? ""} onChange={(v) => update("surgicalHistory", v || null)} />
          <Area label="家族病史" value={draft.familyMedicalHistory ?? ""} onChange={(v) => update("familyMedicalHistory", v || null)} />
          <Area label="当前用药" value={draft.medicationHistory ?? ""} onChange={(v) => update("medicationHistory", v || null)} placeholder="药名、剂量、频次；不清楚可填写按医嘱服药" />
        </RecordSection>

        <RecordSection icon={Stethoscope} title="本次手术与康复信息" helper={role === "family" ? "请以出院记录和医嘱为准" : "护士修改后会同步到家属端"}>
          <Field label="诊断" value={draft.diagnosis} onChange={(v) => update("diagnosis", v)} className="md:col-span-2" />
          <Field label="手术日期" type="date" value={draft.surgeryDate} onChange={(v) => update("surgeryDate", v)} />
          <Select label="手术侧" value={draft.surgicalSide} onChange={(v) => update("surgicalSide", v as PatientRecordInput["surgicalSide"])} options={[["LEFT", "左膝"], ["RIGHT", "右膝"], ["BILATERAL", "双膝"]]} />
        </RecordSection>
      </>}

      {role === "nurse" && !editing ? (
        <details className="group overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#1C1C1E] md:px-6 [&::-webkit-details-marker]:hidden">
            <span>康复量表趋势与居家中医调护</span>
            <ChevronDown className="size-4 shrink-0 text-[#8E8E93] transition-transform duration-200 group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-[#F2F2F7] p-3 md:p-5">
            <RecoveryCurveChart key={"curve-" + patient.id} patient={patient} />
            <NurseTcmSummary id={patient.id} />
          </div>
        </details>
      ) : null}
    </div>
  </section>;
}

export type DetailRow = [label: string, value: string | null | undefined, phone?: boolean];

export function DetailRows({ rows }: { rows: DetailRow[] }) {
  return <dl className="divide-y divide-[#E5E5EA] text-[0.9375rem]">
    {rows.map(([label, value, phone]) => (
      <div key={label} className={`flex items-baseline justify-between gap-4 leading-5 md:py-3 ${phone ? "py-3" : "py-2"}`}>
        <dt className="shrink-0 text-[#636366]">{label}</dt>
        <dd className="min-w-0 whitespace-pre-wrap text-right [overflow-wrap:anywhere]">
          {phone && value ? <a className="py-3 text-[#0066CC] hover:underline" href={`tel:${value}`}>{value}</a> : value || "未填写"}
        </dd>
      </div>
    ))}
  </dl>;
}

function RecordDetails({ record }: { record: PatientRecordInput }) {
  const groups: { title: string; rows: DetailRow[] }[] = [
    { title: "诊断与健康史", rows: [
      ["诊断", record.diagnosis], ["过敏药物或物质", record.allergyHistory],
      ["既往病史", record.pastMedicalHistory], ["既往手术史", record.surgicalHistory],
      ["家族病史", record.familyMedicalHistory], ["当前用药", record.medicationHistory],
    ] },
    { title: "联系方式与紧急联系人", rows: [
      ["患者电话", record.phone, true], ["居住地址", record.homeAddress],
      ["紧急联系人", record.emergencyContactName], ["与患者关系", record.emergencyContactRelation],
      ["紧急联系人电话", record.emergencyContactPhone, true],
    ] },
    { title: "身份与基本信息", rows: [
      ["性别", record.gender && { MALE: "男", FEMALE: "女", OTHER: "其他" }[record.gender]],
      ["出生日期", record.dateOfBirth], ["血型", record.bloodType], ["民族", record.ethnicity],
      ["籍贯", record.nativePlace], ["国籍", record.nationality],
      ["婚姻状况", record.maritalStatus], ["职业", record.occupation],
    ] },
  ];
  const [expanded, setExpanded] = useState(false);
  const missing = groups.flatMap(group => group.rows).filter(([, value]) => !value).length;

  return <div className="grid items-start gap-3 md:grid-cols-2">
    {groups.map(({ title, rows }) => {
      const visible = expanded ? rows : rows.filter(([, value]) => value);
      return visible.length > 0 && (
        <section key={title} className="min-w-0 rounded-[22px] bg-white px-4 pb-1 pt-4 md:px-6">
          <h3 className="font-semibold">{title}</h3>
          <DetailRows rows={visible} />
        </section>
      );
    })}
    {missing > 0 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="min-h-11 rounded-[22px] bg-white text-sm font-medium text-[#0066CC] md:col-span-2">
      {expanded ? "收起" : "查看"}未填写项（{missing}）
    </button>}
  </div>;
}

function RecordSection({ icon: Icon, title, helper, children }: { icon: typeof UserRound; title: string; helper: string; children: React.ReactNode }) {
  return <section className="rounded-[22px] bg-white p-4 md:p-6"><div className="mb-4 flex items-start gap-3"><Icon className="mt-0.5 size-5 text-[#0066CC]" /><div><h3 className="font-semibold text-ink-900">{title}</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">{helper}</p></div></div><div className="grid gap-4 md:grid-cols-3">{children}</div></section>;
}
function Field({ label, value, onChange, type = "text", placeholder, className = "" }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string; className?: string }) {
  return <label className={`space-y-2 ${className}`}><span className="text-sm font-semibold text-slate-600">{label}</span><Input type={type} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}
function Select({ label, value, options, onChange }: { label: string; value: string; options: Array<[string, string]>; onChange: (value: string) => void; disabled?: boolean }) {
  return <label className="space-y-2"><span className="text-sm font-semibold text-slate-600">{label}</span><select className="h-11 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}
function Area({ label, value, onChange, disabled, placeholder }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; placeholder?: string }) {
  return <label className="space-y-2"><span className="text-sm font-semibold text-slate-600">{label}</span><Textarea value={value} disabled={disabled} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}
function Notice({ children, success = false }: { children: React.ReactNode; success?: boolean }) {
  return <p role={success ? undefined : "alert"} className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${success ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>{success ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}{children}</p>;
}
