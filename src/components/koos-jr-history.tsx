"use client";

import { useEffect, useState } from "react";
import { LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { KoosJrRecord } from "@/lib/koos-jr";

export async function readKoosHistory(patientId: string, signal: AbortSignal): Promise<KoosJrRecord[]> {
  const params = new URLSearchParams({ patientId, kind: "KOOS_JR", limit: "30" });
  const response = await fetch("/api/clinical-checkins?" + params, { signal, cache: "no-store" });
  if (!response.ok) throw new Error();
  return response.json();
}

export function PatientKoosHistory({ patientId }: { patientId: string }) {
  const [rows, setRows] = useState<KoosJrRecord[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => readKoosHistory(patientId, controller.signal).then(data => {
      if (!controller.signal.aborted) { setRows(data); setFailed(false); }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [patientId]);
  if (failed) return <p>暂时无法读取 KOOS JR 自评。</p>;
  return rows ? <KoosJrHistory rows={rows} /> : <p>正在读取自评…</p>;
}

export function KoosJrHistory({ rows }: { rows: KoosJrRecord[] }) {
  const [latest, previous] = rows;
  if (!latest) return <p>暂无 KOOS JR 自评记录。</p>;
  const delta = previous ? Math.round((latest.score - previous.score) * 10) / 10 : null;
  return <section className="min-w-0 space-y-2">
    <h2 className="text-lg font-semibold">KOOS JR · 膝盖功能自评</h2>
    <div className="flex flex-wrap items-baseline gap-2">
      <strong className="text-5xl tracking-tight text-[#0062cc]">{latest.score.toFixed(1)}</strong>
      <span>/ 100 分</span>
      <span className="font-medium">{delta === null ? "首次自评" : delta === 0 ? "与上次持平" :
        "较上次" + (delta > 0 ? "进步" : "下降") + Math.abs(delta).toFixed(1) + " 分"}</span>
    </div>
    <p>{latest.summary}</p>
    <p className="text-sm text-slate-600">{latest.recordedAt.slice(0, 10)} · 最近 {rows.length} 次，分数越高越好</p>
    <div className="h-36 min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={[...rows].reverse()} margin={{ left: 4, right: 22, top: 10 }}>
          <XAxis dataKey="recordedAt" tickFormatter={v => v.slice(5, 10)} fontSize={12} />
          <YAxis domain={[0, 100]} width={32} fontSize={12} />
          <Tooltip labelFormatter={v => new Date(String(v)).toLocaleString("zh-CN")} />
          <Line dataKey="score" name="自评得分" stroke="#0062cc" strokeWidth={3} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </section>;
}
