"use client";

import Link from "next/link";
import { useState } from "react";
import { Bookmark, Check, ChevronLeft, ChevronRight, Hand, HeartHandshake, House, LockKeyhole, ShieldCheck, Snowflake, Soup, ThermometerSun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tcmTime } from "@/components/tcm-summary";
import { useTcmState } from "@/components/use-tcm-state";
import { tcmItems, tcmNames, tcmStages, tcmStatuses, type TcmPayload } from "@/lib/tcm-protocol";

const icons = {
  ice_elevation: Snowflake, acupoint_massage: Hand, heat_fumigation: ThermometerSun,
  dietary_therapy: Soup, emotional_care: HeartHandshake, daily_living: House,
};
const badges = {
  PRIORITY: "bg-blue-50 text-blue-800", RECOMMENDED: "bg-emerald-50 text-emerald-800",
  CAUTION: "bg-amber-50 text-amber-900", LOCKED_CONTRAINDICATED: "bg-red-50 text-red-700",
};
const card = "min-w-0 rounded-3xl bg-white p-5";
const date = (time: Date) => time.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });

export default function TcmKnowledgePage() {
  const { state, error, refresh } = useTcmState();
  const [saving, setSaving] = useState<TcmPayload>();
  const [notice, setNotice] = useState("");
  async function save(payload: TcmPayload) {
    if (!state || saving) return;
    setSaving(payload);
    setNotice("");
    try {
      const response = await fetch("/api/clinical-checkins", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId: state.patientId, kind: "TCM_CHECKIN", payload }),
      });
      if (!response.ok) {
        setNotice((await response.json()).error || "保存失败，请重试");
      } else {
        setNotice(tcmNames[payload.itemId] + (payload.action === "BOOKMARKED" ? "已收藏" : "已记录完成"));
      }
    } catch {
      setNotice("未能确认保存结果，请刷新查看。");
    } finally {
      refresh();
      setSaving(undefined);
    }
  }
  const heat = state?.modules.heat_fumigation;
  return <main className="min-h-dvh bg-[#F2F2F7] text-[#1C1C1E] [overflow-wrap:anywhere]">
    <div className="mx-auto max-w-5xl space-y-4 px-4 pt-3 pb-32 md:px-8">
      <nav className="flex items-center justify-between text-[#0066CC]">
        <Link className="-ml-1 inline-flex min-h-11 items-center" href="/browse"><ChevronLeft size={20} />浏览</Link>
        <Link className="hidden md:inline" href="/family">返回家属端</Link>
      </nav>
      <h1 className="text-3xl font-bold tracking-tight">中医康复调护</h1>
      {!state ? <div className={card} role="status">{error || "正在核对档案与快筛…"}
        {error && <Button variant="ghost" onClick={refresh}>重试</Button>}</div> : <>
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
            <h2 className="flex items-center gap-2 font-medium"><ShieldCheck className="shrink-0 text-teal-700" />当前分期与安全门控</h2>
            <span>{state.demo && "演示 · "}{state.name}</span>
          </div>
          <p className="mt-3 text-2xl font-bold">{state.stage ? `术后第 ${state.postOpDay} 天 · ${tcmStages[state.stage]}` : "手术日期待核对"}</p>
          {state.alert && <p role="alert" className="mt-3 font-semibold text-red-700">{state.alert}</p>}
          <div className="my-3 flex flex-wrap gap-2 text-sm font-medium">
            {(["heat_fumigation", "acupoint_massage"] as const).map(id =>
              <span key={id} className={"rounded-lg px-2 py-1 " + badges[state.modules[id].status]}>
                {id === "heat_fumigation" ? "热敷" : "按揉"} · {tcmStatuses[state.modules[id].status]}
              </span>)}
          </div>
          {!state.alert && <p>{state.simulated && "模拟记录 · "}{state.movement}</p>}
          {heat?.herbDrugWarning && <p className="mt-2 text-sm leading-6 text-amber-900">{heat.herbDrugWarning}</p>}
          <Link className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-sm text-[#0066CC]" href="/family/safety-check">
            <span className="text-gray-600">{state.screenedAt ? "上次快筛 " + tcmTime(state.screenedAt) : "暂无有效快筛"}</span>
            <span className="inline-flex items-center">更新安全快筛<ChevronRight size={17} /></span>
          </Link>
        </section>
        <h2 className="pt-2 text-xl font-semibold">今日调护</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {tcmItems.map(itemId => {
            const item = state.modules[itemId];
            const Icon = icons[itemId];
            const locked = item.status === "LOCKED_CONTRAINDICATED";
            const bookmarked = state.bookmarks.includes(itemId);
            const last = state.completed.find(row => row.itemId === itemId);
            const done = last && date(new Date(last.recordedAt)) === date(new Date());
            return <article key={itemId} className={card + " flex flex-col gap-3"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-2 text-lg font-semibold"><Icon size={21} className="text-teal-700" />{tcmNames[itemId]}</h3>
                <span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + badges[item.status]}>{tcmStatuses[item.status]}</span>
              </div>
              {locked ? <p className="font-semibold leading-6 text-red-700">{item.lockReason}</p>
                : <p className="leading-7 text-gray-700">{item.personalizedTip}</p>}
              {item.herbDrugWarning && <p className="text-sm leading-6 text-amber-900">{item.herbDrugWarning}</p>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500">
                <span>{last ? "最近完成 " + tcmTime(last.recordedAt) : "暂无完成记录"}</span>
                <Button variant="ghost" className="min-h-11 px-2 text-[#0066CC] disabled:opacity-100"
                  disabled={!!saving || bookmarked} onClick={() => save({ itemId, action: "BOOKMARKED" })}>
                  <Bookmark fill={bookmarked ? "currentColor" : "none"} />{bookmarked ? "已收藏" : "收藏"}
                </Button>
              </div>
              <Button className="min-h-12 w-full rounded-2xl bg-[#0066CC] text-base text-white shadow-none hover:bg-blue-800"
                disabled={!!saving || locked || done} onClick={() => save({ itemId, action: "COMPLETED" })}>
                {locked ? <><LockKeyhole />禁止完成打卡</> : done ? <><Check />今日已完成</> : "记录今日调护完成"}
              </Button>
            </article>;
          })}
        </div>
        <p className="text-sm text-gray-600">调护提示依据最近一次快筛，症状变化请及时更新。具体操作请遵医嘱。</p>
      </>}
      {notice && <button role="status" onClick={() => setNotice("")} className="fixed inset-x-4 bottom-24 z-50 mx-auto w-fit max-w-[90vw] rounded-2xl bg-gray-900 px-4 py-3 text-sm text-white shadow-lg">{notice}　×</button>}
    </div>
  </main>;
}
