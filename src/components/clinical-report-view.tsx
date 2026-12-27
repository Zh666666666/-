"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { speakChinese, stopSpeech } from "@/lib/speech";

type Props = {
  provider: string;
  report: string;
  recommendation: string;
  children?: ReactNode;
};

function providerLabel(provider: string) {
  if (provider.startsWith("local")) return "内置康复解读引擎";
  return "AI 康复解读助手";
}

export function ClinicalReportView({ provider, report, recommendation, children }: Props) {
  const [reading, setReading] = useState(false);
  const active = useRef(false);
  useEffect(() => () => {
    if (active.current) stopSpeech();
  }, [report, recommendation]);
  const sections = report.split(/(?=【[^】\n]+】)/).map(part => part.trim()).filter(Boolean).map(part => {
    const heading = part.match(/^【([^】\n]+)】/);
    return { title: heading?.[1], body: part.slice(heading?.[0].length ?? 0).trim() };
  });
  const professional = sections.filter(section => section.title === "医护专业速览");
  const visible = sections.filter(section => section.title !== "医护专业速览");
  const actions = recommendation.trim().replaceAll("坏帧", "异常读数")
    .replaceAll("复核近期趋势回退的原因", "看看最近为什么弯得少了");
  const steps = actions.split(/\r?\n(?=\s*\d+[.．、)）])/);
  const numbered = /^\d+[.．、)）]/.test(steps[0]);
  const card = "min-w-0 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 md:p-5";

  return (
    <div className="min-w-0 space-y-4 text-[17px] leading-8 text-slate-900 [overflow-wrap:anywhere]">
      <Button className="min-h-14 w-full rounded-2xl text-xl" onClick={() => {
        if (reading) return stopSpeech();
        const intro = visible.slice(0, 4).map(({ title, body }) => [title, body].filter(Boolean).join("。"));
        setReading(true);
        active.current = true;
        speakChinese([...intro, "接下来照着做", actions.split("【医护专业速览】")[0]].join("。"), () => {
          active.current = false;
          setReading(false);
        });
      }}>{reading ? "停止播报" : "🔊 念给我听"}</Button>
      {visible.map(({ title, body }, i) => {
        const lead = title === "关节现在正不正常" || title === "一句话结论";
        const tone = /停练|暂停训练/.test(body) ? "bg-rose-50 text-rose-950" : "bg-teal-50 text-teal-950";
        return (
          <section key={i} className={lead ? "rounded-2xl p-4 md:p-5 " + tone : card}>
            {title && <h3 className="mb-2 text-lg font-bold">{title}</h3>}
            <p className={lead ? "whitespace-pre-line text-2xl font-bold leading-9" : "whitespace-pre-line"}>{body}</p>
          </section>
        );
      })}
      <section className={card}>
        <h3 className="mb-3 text-xl font-bold">接下来照着做</h3>
        {numbered ? (
          <ol className="list-decimal space-y-3 pl-6 marker:font-bold">
            {steps.map((step, i) => (
              <li key={i} className={/立刻就医|立即呼叫急救/.test(step) ? "font-semibold text-rose-900" : undefined}>
                <span className="whitespace-pre-line">{step.replace(/^\s*\d+[.．、)）]\s*/, "")}</span>
              </li>
            ))}
          </ol>
        ) : <p className="whitespace-pre-line">{actions}</p>}
      </section>
      {(professional.length > 0 || children) && (
        <details className="min-w-0 rounded-2xl bg-slate-50 px-4 text-base leading-7 text-slate-800">
          <summary className="cursor-pointer py-3 font-semibold">查看医护专业参数（供医生/护士复核）</summary>
          <div className="space-y-4 pb-4">
            {professional.map(({ body }, i) => <p key={i} className="whitespace-pre-line">{body}</p>)}
            {children}
          </div>
        </details>
      )}
      <p className="text-sm text-slate-600">解读来源 · {providerLabel(provider)}</p>
    </div>
  );
}
