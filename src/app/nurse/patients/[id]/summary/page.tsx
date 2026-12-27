import Link from "next/link";
import { TcmSummary } from "@/components/tcm-summary";
import { loadTcmState } from "@/lib/tcm-data";
import { notFound } from "next/navigation";
import { buildStageExercisePlan } from "@/lib/rehab-coach";
import { loadSoapData } from "@/lib/soap-data";
import { stageNames } from "@/lib/soap-synthesis";
import { isDemoMode } from "@/lib/env";
import { PrintButton } from "./print-button";
import "./summary.css";

const date = (value: string) => new Date(value).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
const missing = "暂无记录";

export default async function SummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await loadSoapData(id, true);
  if (!data) notFound();
  const tcm = await loadTcmState(id);
  const { role, patient, records, draft, koosJr, safetyCheckin, prescription, notes } = data;
  const recent = records.sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt)).slice(0, 5);
  let plan;
  try {
    plan = buildStageExercisePlan(patient.surgeryDate, patient.targetFlexion, prescription);
  } catch {
    plan = null;
  }
  return <main className="visit-sheet mx-auto max-w-4xl bg-white p-4 text-sm leading-relaxed text-black [overflow-wrap:anywhere] md:p-8">
    <div className="mb-5 flex items-center justify-between gap-2 print:hidden">
      <Link className="text-blue-700" href={role === "family" ? "/family/history" : "/nurse"}>返回{role === "family" ? "历史趋势" : "护士工作台"}</Link>
      <PrintButton />
    </div>
    <header className="border-b-2 pb-2">
      <h1 className="text-xl font-bold">全膝关节置换术 · 门诊复诊摘要单</h1>
      <p>{isDemoMode() && "演示数据 · "}生成日期 {date(new Date().toISOString())}　病历号 {patient.medicalRecordNo}</p>
      <p><strong>{patient.name}</strong>　{patient.age} 岁　{patient.diagnosis}　{{ LEFT: "左膝", RIGHT: "右膝", BILATERAL: "双膝" }[patient.surgicalSide]}　手术日期 {date(patient.surgeryDate)}</p>
    </header>
    {tcm && <TcmSummary state={tcm} />}
    <section>
      <h2>康复评估与用药</h2>
      <p>{draft.subjective}</p>
      <p>{draft.objective}</p>
      {safetyCheckin && <p>快筛（{date(safetyCheckin.recordedAt)}）{safetyCheckin.summary}</p>}
    </section>
    <section>
      <h2>训练历史 · 最近 5 条</h2>
      {recent.length ? recent.map(row => <p key={row.id}>{date(row.recordedAt)}　{row.source === "MANUAL" ? "手工" : "设备"}　屈曲 {row.flexionAngle}° / 伸直 {row.extensionAngle}°　活动 {row.activityFrequency ?? "—"} 次</p>) : missing}
      <h2>KOOS JR 历次评分</h2>
      {koosJr.map(row => <span key={row.id} className="mr-4 inline-block">{date(row.recordedAt)}　{row.score} 分</span>)}
      {!koosJr.length && missing}
    </section>
    <section>
      <h2>跟练处方</h2>
      {!prescription && <p>护士处方暂无记录，以下为分期参考。</p>}
      {plan ? <>
        <p>{stageNames[plan.stage]} · 目标屈曲 {plan.targetFlexion}° · 疼痛达 {plan.stopPainThreshold} 分停练　{plan.note}</p>
        <p>{plan.exercises.map(item => item.title + " " + item.targetReps + "次 × " + item.holdSeconds + "秒" +
          (item.sensorGuided ? " / " + item.targetAngleDeg + "°" : "")).join("，")}</p>
      </> : "无法计算跟练计划，请核对手术日期及目标。"}
    </section>
    <section>
      <h2>SOAP 护理记录 · 最近 5 条</h2>
      {!notes.length && missing}
      {notes.map(row => <article key={row.id} className="mb-2 whitespace-pre-wrap">
        <strong>{date(row.createdAt)}　{row.nurseName}</strong>　S {row.soap?.subjective || missing}　O {row.soap?.objective || missing}　A {row.soap?.assessment || missing}　P {row.soap?.plan || missing}
      </article>)}
    </section>
    <footer className="mt-4 border-t pt-2">
      <p>本摘要仅供复诊沟通，风险提示和 AI 分析不能替代医生诊断或医嘱。</p>
      <h2>门诊复诊医师意见</h2>
      <div className="h-16 border-b" />
      <p className="mt-3 text-right">医师签名 __________　日期 __________</p>
    </footer>
  </main>;
}
