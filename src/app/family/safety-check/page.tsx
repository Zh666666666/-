"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Camera, ChevronLeft, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  evaluateSafetyCheckin, medicationLabels, painContexts, painLocations,
  type SafetyCheckinPayload, type SafetyRecord,
} from "@/lib/clinical-safety";

const symptoms = {
  peChestPainOrDyspnea: "胸痛或呼吸困难",
  dvtCalfSwelling: "小腿肿胀",
  dvtCalfTenderness: "小腿按着痛",
  dvtCalfWarmth: "小腿发热",
  woundRednessSpreading: "切口红肿扩大",
  woundDrainageOrOdor: "切口渗液或异味",
  woundDehiscence: "切口裂开",
  feverOver383: "体温 ≥ 38.3℃",
};
type Symptom = keyof typeof symptoms;
type Medication = SafetyCheckinPayload["anticoagulantTaken"];
const keys = Object.keys(symptoms) as Symptom[];
const choice = "min-h-12 rounded-xl bg-[#F2F2F7] px-2 py-3 font-medium aria-pressed:bg-[#0065CE] aria-pressed:text-white";

function Choices<T extends string>({ title, labels, value, onChange }: {
  title: string; labels: Record<T, string>; value?: T; onChange: (key: T) => void;
}) {
  return <fieldset className="min-w-0">
    <legend className="mb-2 font-semibold">{title}</legend>
    <div className="grid grid-cols-3 gap-2">
      {(Object.keys(labels) as T[]).map(key => (
        <button type="button" className={choice} key={key} aria-pressed={key === value}
          onClick={() => onChange(key)}>{labels[key]}</button>
      ))}
    </div>
  </fieldset>;
}

async function compressPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    for (let side = 1440; side >= 320; side *= 0.8) {
      const ratio = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", 0.82);
      if (url.startsWith("data:image/jpeg;base64,") && url.length <= 200 * 1024) return url;
    }
    throw new Error();
  } finally {
    bitmap.close();
  }
}

export default function SafetyCheckPage() {
  const [patient, setPatient] = useState<{ id: string; name: string }>();
  const [history, setHistory] = useState<SafetyRecord[]>([]);
  const [selected, setSelected] = useState<Symptom[] | null>(null);
  const [temperature, setTemperature] = useState("");
  const [anticoagulant, setAnticoagulant] = useState<Medication>();
  const [analgesic, setAnalgesic] = useState<Medication>();
  const [name, setName] = useState("");
  const [location, setLocation] = useState<SafetyCheckinPayload["painLocation"]>();
  const [context, setContext] = useState<SafetyCheckinPayload["painContext"]>();
  const [photo, setPhoto] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SafetyRecord>();
  const emergency = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const dashboard = await fetch("/api/dashboard", { signal, cache: "no-store" });
      if (!dashboard.ok) throw new Error();
      const current = (await dashboard.json()).patients[0];
      if (!current) return setError("请先在家庭档案中绑定患者。");
      setPatient(current);
      const res = await fetch("/api/clinical-checkins?kind=SAFETY_CHECKIN&patientId=" + encodeURIComponent(current.id), { signal });
      if (!res.ok) throw new Error();
      const rows = await res.json();
      if (!signal.aborted) setHistory(rows);
    }
    load().catch(() => { if (!signal.aborted) setError("读取失败，请检查登录状态并刷新。"); });
    return () => controller.abort();
  }, []);

  function toggle(key: Symptom) {
    if (selected?.includes(key)) {
      const rest = selected.filter(item => item !== key);
      setSelected(rest.length ? rest : null);
    } else {
      setSelected([...(selected ?? []), key]);
      if (key === "peChestPainOrDyspnea") emergency.current?.showModal();
    }
  }

  async function attach(file: File) {
    setCompressing(true);
    setError("");
    setPhoto(null);
    try {
      setPhoto(await compressPhoto(file));
    } catch {
      setError("照片处理失败，请重新拍摄或先不附照片。");
    } finally {
      setCompressing(false);
    }
  }

  async function submit() {
    if (!patient || !selected || !anticoagulant || !analgesic || !location || (location !== "NONE" && !context)) {
      setError("请确认症状、两种用药情况和疼痛情况。");
      return;
    }
    const payload: SafetyCheckinPayload = {
      ...Object.fromEntries(keys.map(key => [key, selected.includes(key)])) as Record<Symptom, boolean>,
      temperatureC: temperature ? Number(temperature) : null,
      anticoagulantTaken: anticoagulant, anticoagulantName: anticoagulant === "NOT_PRESCRIBED" ? null : name.trim() || null,
      analgesicTaken: analgesic, painLocation: location, painContext: location === "NONE" ? "REST" : context!,
      woundPhotoDataUrl: photo,
    };
    const evaluation = evaluateSafetyCheckin(payload);
    if (evaluation.code === "PE_EMERGENCY") emergency.current?.showModal();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/clinical-checkins", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: patient.id, kind: "SAFETY_CHECKIN", payload }),
      });
      if (!response.ok) throw new Error();
      const row = await response.json();
      setResult(row);
      setHistory(items => [row, ...items].slice(0, 7));
      window.scrollTo(0, 0);
    } catch {
      setError("提交未确认，请检查网络和登录状态。" + (evaluation.flags.length ? evaluation.summary : ""));
    } finally {
      setSaving(false);
    }
  }

  return <main className="app-workspace min-h-screen bg-[#F2F2F7] px-4 pt-5 pb-32 text-[17px] text-[#1C1C1E]">
    <div className="mx-auto max-w-xl space-y-5">
      <Link href="/family" className="-my-1.5 -ml-1 inline-flex min-h-11 items-center text-[#0065CE]"><ChevronLeft />家庭首页</Link>
      <h1 className="text-3xl font-bold tracking-tight">每日安全快筛</h1>
      <p>{patient?.name} · 约 30 秒，按今天的实际情况填写</p>
      <a href="tel:120" className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-center text-[0.9375rem] font-semibold text-red-700 active:bg-red-100"><Phone className="size-4 shrink-0" />胸痛或呼吸困难？立即拨打 120</a>
      {result ? <section role="status" className="space-y-4 rounded-3xl bg-white p-5">
        <h2 className="text-xl font-semibold">已打卡</h2>
        <p className={result.riskLevel === "HIGH" ? "font-bold text-red-700" : ""}>{result.summary}</p>
        <Link className="block text-[#0065CE]" href="/family">返回家庭首页</Link>
      </section> : <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <fieldset disabled={saving} className="min-w-0 space-y-6 rounded-3xl bg-white p-4 md:p-6">
          <div>
            <h2 className="mb-3 text-xl font-semibold">今天有这些情况吗？可多选</h2>
            <div className="grid grid-cols-2 gap-2">
              {keys.map(key => <button key={key} type="button" aria-pressed={!!selected?.includes(key)}
                className={choice} onClick={() => toggle(key)}>{symptoms[key]}</button>)}
              <button type="button" className={choice + " col-span-2"} aria-pressed={selected?.length === 0}
                onClick={() => setSelected([])}>以上都没有</button>
            </div>
            {(selected?.length || Number(temperature) >= 38.3) ? <p role="alert" className="mt-3 font-semibold text-red-700">
              {selected?.includes("peChestPainOrDyspnea") ? "立即拨打 120。" : "请立即就医。"}不要等待打卡或护士回复。
            </p> : null}
          </div>
          <label className="block">实测体温（℃，选填）
            <input type="number" inputMode="decimal" min="30" max="45" step="0.1" value={temperature}
              onChange={e => setTemperature(e.target.value)} className="mt-2 w-full rounded-xl border p-3" placeholder="未测可留空" />
          </label>
          <Choices title="抗凝药" labels={medicationLabels} value={anticoagulant} onChange={setAnticoagulant} />
          {anticoagulant && anticoagulant !== "NOT_PRESCRIBED" && <input aria-label="抗凝药名" placeholder="抗凝药名（选填）"
            className="w-full rounded-xl border p-3" maxLength={64} value={name} onChange={e => setName(e.target.value)} />}
          <Choices title="止痛药" labels={medicationLabels} value={analgesic} onChange={setAnalgesic} />
          <Choices title="哪里疼？" labels={painLocations} value={location} onChange={setLocation} />
          {location && location !== "NONE" && <Choices title="什么时候疼？" labels={painContexts} value={context} onChange={setContext} />}
          <div className="space-y-3">
            <p>请在明亮、均匀的自然光下拍清切口，避开阴影，不拍脸或个人信息。</p>
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-50 text-[#0065CE] focus-within:ring-2">
              <Camera />{compressing ? "正在压缩…" : "拍摄切口（选填）"}
              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
                disabled={compressing} onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void attach(file);
                }} />
            </label>
            {photo && <><Image unoptimized src={photo} alt="待提交的切口照片" width={240} height={180} className="h-auto max-w-full rounded-xl" />
              <button type="button" onClick={() => setPhoto(null)}>移除照片</button></>}
          </div>
          <Button size="xl" disabled={!patient || compressing || saving} className="w-full bg-[#0065CE] text-lg">
            {saving ? "正在提交…" : "提交安全快筛"}
          </Button>
        </fieldset>
      </form>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <h2 className="text-xl font-semibold">最近打卡</h2>
      <ul className="divide-y divide-gray-200 rounded-3xl bg-white px-4">
        {!history.length && <li className="py-4">暂无记录</li>}
        {history.map(row => <li className="space-y-1 py-4" key={row.id}>
          <p className="text-sm text-gray-600">{new Date(row.recordedAt).toLocaleString("zh-CN")} · {row.nurseReviewedAt ? "护士已阅" : "待护士查看"}</p>
          <p>{row.summary}</p>
          <p>抗凝药{medicationLabels[row.payload.anticoagulantTaken]} · 止痛药{row.payload.analgesicTaken ? medicationLabels[row.payload.analgesicTaken] : "未记录"}</p>
        </li>)}
      </ul>
    </div>
    <dialog ref={emergency} aria-labelledby="emergency-title" className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-red-800 text-white backdrop:bg-red-800">
      <div className="mx-auto flex min-h-full max-w-lg flex-col justify-center gap-8 p-6">
        <h2 id="emergency-title" className="text-4xl font-bold">立即拨打 120</h2>
        <p className="text-2xl">胸痛或呼吸困难可能是急症。请马上呼救，不要等待护士回复。</p>
        <a href="tel:120" className="flex items-center justify-center gap-3 rounded-2xl bg-white py-5 text-3xl font-bold text-red-800"><Phone />拨打 120</a>
        <button onClick={() => emergency.current?.close()}>我已了解，返回记录</button>
      </div>
    </dialog>
  </main>;
}
