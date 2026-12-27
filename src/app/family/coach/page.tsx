"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, Snowflake, Radio, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DashboardData } from "@/lib/rehab";
import { buildStageExercisePlan, rehabPrescriptionPayloadSchema, type CoachExercise } from "@/lib/rehab-coach";
import { speakChinese, stopSpeech } from "@/lib/speech";
import { Session } from "./session";

const card = "min-w-0 rounded-3xl bg-white p-5";
const control = "min-h-13 w-full rounded-2xl text-lg md:text-lg";
const stages = { EARLY: "早期", INTERMEDIATE: "中期", ADVANCED: "进阶期" };

const diagrams = {
  ankle: ["M12 55H89L85 31", "M89 55l14 -14", "M98 27q11 6 10 16l-5 -6m5 6 4 -7"],
  quad: ["M12 54H97V36", "M12 54L55 40 97 54", "M55 16v20l-6 -7m6 7 6 -7"],
  slide: ["M12 58L48 28 78 58l9 -11", "M12 58H107V42", "M106 65H75l6 -5m-6 5 6 5"],
  seated: ["M28 22V40H66L52 72h15", "M66 40l33 22", "M94 73H76l6 -5m-6 5 6 5"],
  extension: ["M12 48H96V29M87 64h16", "M12 48L53 34 96 48", "M53 10v20l-6 -7m6 7 6 -7"],
  raise: ["M12 60L95 27l-5 -13", "M12 60H99V47", "M106 55V25l-6 7m6 -7 6 7"],
  chair: ["M29 24V42H64L60 71h15M30 30l27 8", "M46 15V70", "M87 53V18l-6 7m6 -7 6 7"],
  squat: ["M55 24L39 43 68 52 58 72h15M51 29L92 33V72", "M58 26V72", "M22 20v27l-6 -7m6 7 6 -7"],
  step: ["M46 22V43L29 72h12M46 43L69 35V55h12M46 28L92 18", "M56 76V59H96", "M17 58V29l-6 7m6 -7 6 7"],
};

function Diagram({ exercise }: { exercise: CoachExercise }) {
  const id = exercise.illustrationKey;
  const [pose, start, arrow] = diagrams[id];
  const heads: Partial<Record<CoachExercise["id"], number>> = { seated: 28, chair: 29, squat: 58, step: 46 };
  const head = heads[id];
  return <svg viewBox="0 0 120 84" role="img" aria-label={exercise.title + "示意图"} className="w-24 shrink-0 rounded-2xl bg-teal-50"
    strokeLinecap="round" strokeLinejoin="round" fill="none">
    {head && <circle cx={head} cy="12" r="7" fill="#134e4a" />}
    {(id === "chair" || id === "seated") && <path d="M17 25V48H48V74M17 48V74" stroke="#94a3b8" strokeWidth="4" />}
    <path d={start} stroke="#94a3b8" strokeDasharray="4 5" strokeWidth="4" />
    <path d={pose} stroke="#08695f" strokeWidth="6" />
    <path d={arrow} stroke="#0062cc" strokeWidth="3" />
  </svg>;
}

function IceTimer({ disabled, end, setEnd }: { disabled: boolean; end: number; setEnd: (time: number) => void }) {
  const [remaining, setRemaining] = useState(900);
  useEffect(() => {
    if (!end) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) {
        clearInterval(timer);
        setEnd(0);
        speakChinese("十五分钟到了，请取下冰袋，看看皮肤。");
      }
    }, 250);
    return () => clearInterval(timer);
  }, [end, setEnd]);
  return <section className={card}>
    <h2 className="flex items-center gap-2 text-xl font-bold"><Snowflake className="shrink-0 text-blue-600" />练后冰敷与抬高患肢</h2>
    <p className="mt-2">遵医嘱冰敷 15 分钟，隔毛巾，感觉不适请立即取下。请保持页面打开。</p>
    <p role="timer" className="my-4 text-center text-5xl font-semibold tabular-nums">
      {String(Math.floor(remaining / 60)).padStart(2, "0")}:{String(remaining % 60).padStart(2, "0")}
    </p>
    {!remaining && <p role="status">时间到了，请取下冰袋。</p>}
    <div className="grid grid-cols-2 gap-3">
      <Button className={control} disabled={!remaining || disabled} onClick={() => setEnd(end ? 0 : Date.now() + remaining * 1000)}>
        {end ? "暂停" : remaining === 900 ? "开始" : "继续"}
      </Button>
      <Button variant="outline" className={control} onClick={() => { setEnd(0); setRemaining(900); }}>重置</Button>
    </div>
  </section>;
}

async function loadPlan(signal: AbortSignal) {
  const dashboard = await fetch("/api/dashboard", { signal, cache: "no-store" });
  if (!dashboard.ok) throw new Error();
  const patient = ((await dashboard.json()) as DashboardData).patients[0];
  if (!patient) throw new Error();
  const query = new URLSearchParams({ patientId: patient.id, kind: "REHAB_PRESCRIPTION", limit: "1" });
  const response = await fetch("/api/clinical-checkins?" + query, { signal, cache: "no-store" });
  if (!response.ok) throw new Error();
  const [row] = await response.json();
  const rx = row && rehabPrescriptionPayloadSchema.parse(row.payload);
  return { patient, prescribed: !!rx, ...buildStageExercisePlan(patient.surgeryDate, patient.targetFlexion, rx) };
}

export default function CoachPage() {
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof loadPlan>>>();
  const [error, setError] = useState(false);
  const [pain, setPain] = useState(0);
  const [fever, setFever] = useState(false);
  const [ready, setReady] = useState(false);
  const [iceEnd, setIceEnd] = useState(0);
  const [session, setSession] = useState<{ exercise: CoachExercise; live: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    loadPlan(controller.signal).then(setPlan).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => { controller.abort(); stopSpeech(); };
  }, []);
  const unsafe = fever || pain >= (plan?.stopPainThreshold ?? 7);
  const locked = !ready || !!session || !!iceEnd;
  function change() {
    setReady(false);
    setSession(undefined);
  }
  return <main className="app-workspace min-h-screen bg-[#F2F2F7] px-4 pb-32 pt-5 text-[18px] leading-relaxed text-[#1C1C1E] [overflow-wrap:anywhere]">
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/family" className="inline-flex min-h-11 items-center text-[#0062cc]"><ChevronLeft />家庭首页</Link>
      <h1 className="text-3xl font-bold">今日跟练</h1>
      {!plan ? error ? <p role="alert">暂时无法读取处方，请核对档案和手术日期后刷新。</p> : <p>正在读取今日处方…</p> : <>
        <p>{plan.patient.name} · 术后第 {plan.days} 天 · {stages[plan.stage]} · 目标屈曲 {plan.targetFlexion}° · 疼痛 {plan.stopPainThreshold} 分停练 · {plan.prescribed ? "护士处方" : "分期参考"}</p>
        <section className={card}>
          <h2 className="text-xl font-bold">开练前 · 10 秒安全快问</h2>
          <label className="mt-4 block">现在疼几分？ <strong className="float-right">{pain} / 10</strong>
            <input type="range" min="0" max="10" value={pain} className="block h-11 w-full accent-teal-700"
              onChange={event => { change(); setPain(+event.target.value); }} />
          </label>
          <div className="flex justify-between text-base text-slate-600"><span>不疼</span><span>非常疼</span></div>
          <button role="switch" aria-checked={fever} className="my-3 flex min-h-14 w-full items-center justify-between text-left"
            onClick={() => { change(); setFever(!fever); }}>有发热或明显红肿
            <span className={"w-14 rounded-full p-1 " + (fever ? "bg-teal-700" : "bg-slate-300")}>
              <span className={"block size-6 rounded-full bg-white shadow " + (fever ? "ml-auto" : "")} />
            </span>
          </button>
          {unsafe ? <p role="alert" className="font-semibold text-rose-800">今天先别弯腿跟练，请休息并尽快联系护士或医生。</p> :
            ready ? <p className="text-teal-800">已确认，请按医嘱量力练习，不必硬追角度。</p> :
            <Button className={control} onClick={() => setReady(true)}>确认以上情况，选择动作</Button>}
        </section>
        {session && <Session {...session} patientId={plan.patient.id} stop={() => setSession(undefined)} />}
        <h2 className="pt-2 text-2xl font-bold">今日处方动作</h2>
        {plan.note && <p>护士嘱咐 · {plan.note}</p>}
        {plan.exercises.map(exercise => <article key={exercise.id} className={card}>
          <div className="flex items-center gap-3">
            <Diagram exercise={exercise} />
            <div><h3 className="text-xl font-bold">{exercise.title}</h3>
              <p className="text-teal-800">{exercise.targetReps} 次 · 稳住 {exercise.holdSeconds} 秒 {exercise.sensorGuided && "· " + exercise.targetAngleDeg + "°"}</p>
            </div>
          </div>
          <p className="mt-3">{exercise.elderCue}</p>
          <p className="mb-4 text-base text-amber-900">注意 · {exercise.mistakeWarning}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {exercise.sensorGuided && <Button disabled={locked} className={control}
              onClick={() => setSession({ exercise, live: true })}><Radio />双传感角度跟练</Button>}
            <Button disabled={locked} className={control} variant="secondary"
              onClick={() => setSession({ exercise, live: false })}><Volume2 />无传感节拍伴练</Button>
          </div>
        </article>)}
      </>}
      <IceTimer disabled={!!session} end={iceEnd} setEnd={setIceEnd} />
    </div>
  </main>;
}
