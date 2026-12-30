"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { KoosJrHistory, readKoosHistory } from "@/components/koos-jr-history";
import { Button } from "@/components/ui/button";
import { koosJrChoices, koosJrQuestions, type KoosJrRecord } from "@/lib/koos-jr";
import type { PatientSummary } from "@/lib/rehab";

export default function KoosJrPage() {
  const [patient, setPatient] = useState<PatientSummary>();
  const [rows, setRows] = useState<KoosJrRecord[]>([]);
  const [answers, setAnswers] = useState<(number | null)[]>(() => koosJrQuestions.map(() => null));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const count = answers.filter(n => n !== null).length;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const response = await fetch("/api/dashboard", { signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      const current = (await response.json()).patients[0];
      if (!current) return setError("请先在家庭档案中绑定患者。");
      const history = await readKoosHistory(current.id, signal);
      if (!signal.aborted) { setPatient(current); setRows(history); }
    }
    load().catch(() => { if (!signal.aborted) setError("读取失败，请检查登录状态并刷新。"); });
    return () => controller.abort();
  }, []);

  async function submit() {
    if (!patient || saving || count !== answers.length) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/clinical-checkins", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: patient.id, kind: "KOOS_JR", payload: { answers } }),
      });
      if (!response.ok) throw new Error();
      const row: KoosJrRecord = await response.json();
      setRows(current => [row, ...current].slice(0, 30));
      setDone(true);
      window.scrollTo(0, 0);
    } catch {
      setError("未能确认提交结果，请刷新查看历史记录后重试。");
    } finally {
      setSaving(false);
    }
  }

  return <main className="app-workspace min-h-screen bg-[#F2F2F7] px-4 pb-32 pt-5 text-[17px] text-[#1C1C1E]">
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/family" className="-my-1.5 -ml-1 inline-flex min-h-11 items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70"><ChevronLeft className="size-4.5" />家庭首页</Link>
      <h1 className="text-3xl font-bold">膝盖功能自评</h1>
      {!patient && !error && <p>正在读取自评记录…</p>}
      {patient && <p>{patient.name} · KOOS JR</p>}
      {patient && !done && <>
        <p>请回想过去一周的情况，每题选一个最符合的答案。无需现场尝试动作。</p>
        {koosJrQuestions.map((question, i) => (
          <fieldset disabled={saving} key={question} className="min-w-0 rounded-3xl bg-white p-4 shadow-sm">
            <legend className="sr-only">{question}</legend>
            <p aria-hidden className="mb-4 text-xl font-semibold">{i + 1}. {question}</p>
            <div className="grid grid-cols-5 gap-1.5">
              {koosJrChoices.map((choice, value) => (
                <label key={choice} className="cursor-pointer">
                  <input className="peer sr-only" type="radio" name={"question" + i} checked={answers[i] === value}
                    onChange={() => setAnswers(current => current.map((n, index) => i === index ? value : n))} />
                  <span className="flex min-h-16 items-center justify-center rounded-xl bg-[#F2F2F7] text-base font-medium peer-checked:bg-[#0062cc] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-900 md:text-lg">{choice}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <Button disabled={saving || count !== answers.length} onClick={submit} className="h-14 w-full rounded-2xl bg-[#0062cc] text-xl text-white">
          {saving ? "正在提交…" : `提交自评（已答 ${count}/7）`}
        </Button>
      </>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {patient && <div aria-live="polite" className="rounded-3xl bg-white p-5 shadow-sm">
        {done && <p className="mb-3 font-semibold text-emerald-800">已保存本次自评</p>}
        <KoosJrHistory rows={rows} />
      </div>}
    </div>
  </main>;
}
