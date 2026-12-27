"use client";

import { useEffect, useState } from "react";
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { evaluateRecoveryCurve } from "@/lib/recovery-curve";
import type { KneeDataPoint, PatientSummary } from "@/lib/rehab";
import { PatientKoosHistory } from "./koos-jr-history";
import { Card } from "./ui/card";

const labels = {
  PRE_OP: "尚未手术", AHEAD: "高于参考带", ON_TRACK: "符合参考范围",
  LAGGING: "恢复稍慢", STIFFNESS_RISK: "关节僵硬风险",
};

export function RecoveryCurveChart({ patient, records }: { patient: PatientSummary; records?: KneeDataPoint[] }) {
  const [history, setHistory] = useState<KneeDataPoint[] | null>();
  useEffect(() => {
    if (records) return;
    const controller = new AbortController();
    fetch("/api/dashboard", { signal: controller.signal, cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) setHistory(data.records);
    }).catch(() => { if (!controller.signal.aborted) setHistory(null); });
    return () => controller.abort();
  }, [records, patient.id]);
  const rows = records ?? history;
  const { points, postOpDay, postOpWeek, latest, status, warning } = evaluateRecoveryCurve(
    patient.surgeryDate, (rows ?? []).filter(row => row.patientId === patient.id),
  );
  return <Card className="min-w-0 space-y-3 rounded-3xl bg-white p-4 text-slate-900 md:p-6">
    <h2 className="text-lg font-semibold">术后恢复趋势 · {patient.name}</h2>
    {warning && <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-semibold text-red-800">{warning}</p>}
    <p>{postOpDay >= 0 && `术后第 ${postOpDay} 天（第 ${postOpWeek} 周） · `}
      {rows === null ? "读取失败，请刷新" : !rows ? "正在读取…" : status ? labels[status] : "暂无术后记录"}</p>
    {latest && <p>最近记录（术后第 {latest.day} 天） · 屈曲 {latest.record.flexionAngle}° · 伸直 {latest.record.extensionAngle}°
      {latest.record.source === "DEMO" && " · 演示数据"}</p>}
    <p className="text-sm text-slate-600">蓝线为屈曲记录，绿色阴影为术后 0–12 周人群参考带。伸直目标 0–5°。{latest && latest.day > 84 && "12 周后按第 12 周范围对照。"}请结合医护评估。</p>
    <div className="h-52 min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={points} margin={{ top: 10, right: 20 }}>
          <XAxis type="number" dataKey="day" domain={[0, "dataMax"]} fontSize={12}
            tickFormatter={day => day + "天"} />
          <YAxis width={40} unit="°" fontSize={12} />
          <Tooltip labelFormatter={day => "术后第 " + day + " 天"} />
          <Area dataKey="band" name="参考范围" unit="°" fill="#34b88b" fillOpacity={0.25} stroke="#279572" isAnimationActive={false} />
          <Line dataKey="flexion" name="屈曲" unit="°" connectNulls stroke="#0062cc" strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <PatientKoosHistory key={patient.id} patientId={patient.id} />
  </Card>;
}
