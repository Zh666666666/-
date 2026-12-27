"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  evaluateSafetyCheckin, flagLabels, medicationLabels, painContexts, painLocations, type SafetyRecord,
} from "@/lib/clinical-safety";

export function NurseSafetyCheck({ patient }: { patient: { id: string; name: string } }) {
  const [row, setRow] = useState<SafetyRecord | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const params = new URLSearchParams({ patientId: patient.id, kind: "SAFETY_CHECKIN", limit: "1" });
        const response = await fetch("/api/clinical-checkins?" + params, { signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const latest: SafetyRecord | undefined = (await response.json())[0];
        if (signal.aborted) return;
        setRow(old => old && old.id === latest?.id && old.nurseReviewedAt ? old : latest ?? null);
        setError("");
      } catch {
        if (!signal.aborted) {
          setRow(undefined);
          setError("读取快筛失败，请刷新重试。");
        }
      } finally {
        if (!signal.aborted) timer = setTimeout(refresh, 30000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [patient.id]);

  async function review(id: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/clinical-checkins/" + encodeURIComponent(id), { method: "PATCH" });
      if (!response.ok) throw new Error();
      const { nurseReviewedAt } = await response.json();
      setRow(old => old?.id === id ? { ...old, nurseReviewedAt } : old);
      setError("");
    } catch {
      setError("标记失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const p = row?.payload;
  const flags = p && evaluateSafetyCheckin(p).flags;
  return <Card className="min-w-0 space-y-3 p-4 [overflow-wrap:anywhere]">
    <h2 className="font-semibold">{patient.name} · 最新安全快筛</h2>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {row && p ? <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <time>{new Date(row.recordedAt).toLocaleString("zh-CN")}</time>
        {flags?.length ? flags.map(flag => <strong key={flag} className="rounded-lg bg-red-100 px-2 py-1 text-red-800">{flagLabels[flag]}</strong>)
          : row.riskLevel === "MEDIUM" ? "用药提醒" : "未见红旗"}
      </div>
      <p>{row.summary}</p>
      <p>抗凝药{p.anticoagulantName && "（" + p.anticoagulantName + "）"} · {medicationLabels[p.anticoagulantTaken]}
        {" ／ 止痛药 · "}{p.analgesicTaken ? medicationLabels[p.analgesicTaken] : "未记录"}</p>
      <p>体温 {p.temperatureC === null ? "未测" : p.temperatureC + "℃"} ／ {painLocations[p.painLocation]}
        {p.painLocation !== "NONE" && " · " + painContexts[p.painContext]}</p>
      {p.woundPhotoDataUrl && <Image unoptimized src={p.woundPhotoDataUrl} alt="患者自查切口照片"
        width={360} height={270} className="h-auto max-w-full rounded-xl" />}
      {row.nurseReviewedAt ? <p>护士已阅 · {new Date(row.nurseReviewedAt).toLocaleString("zh-CN")}</p>
        : <Button disabled={busy} onClick={() => review(row.id)}>标记护士已阅</Button>}
    </> : !error && <p>{row === null ? "暂无打卡" : "读取中…"}</p>}
  </Card>;
}
