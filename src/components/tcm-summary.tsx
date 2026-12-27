import type { TcmState } from "@/lib/tcm-data";
import { tcmNames, tcmStatuses } from "@/lib/tcm-protocol";

export const tcmTime = (value: string) => new Date(value).toLocaleString("zh-CN", {
  timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});

export function TcmSummary({ state }: { state: TcmState }) {
  const { heat_fumigation: heat, acupoint_massage: massage } = state.modules;
  return <section className="break-inside-avoid leading-relaxed [overflow-wrap:anywhere]">
    <h2 className="font-semibold">居家中医调护执行摘要</h2>
    <p>最近完成　{state.completed.slice(0, 3).map(row => tcmTime(row.recordedAt) + " " + tcmNames[row.itemId]).join(" · ") || "暂无打卡"}</p>
    <p>热敷与熏洗 · {tcmStatuses[heat.status]}　穴位轻揉 · {tcmStatuses[massage.status]}</p>
    {heat.lockReason && <p className="font-medium text-red-700 print:text-black">{heat.lockReason}</p>}
    {heat.herbDrugWarning && <p className="text-amber-800 print:text-black">{heat.herbDrugWarning}</p>}
  </section>;
}
