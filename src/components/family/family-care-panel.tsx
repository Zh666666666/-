"use client";

import Link from "next/link";
import { HeartHandshake, HeartPulse, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { carePromiseCards, careToolCards, darkPanelClass, panelClass } from "./family-constants";

export function FamilyCarePanel() {
  return (
    <div className="family-view-enter grid gap-4 md:gap-5">
      <Card className={cn(panelClass, "overflow-hidden md:bg-[#fcf4e4]")}>
        <CardContent className="grid gap-4 p-4 md:grid-cols-[1.05fr_1.4fr] md:gap-5 md:p-6">
          <div className={cn(darkPanelClass, "p-4 md:p-5")}>
            <Badge className="bg-[#ddb474] text-[#12211c]">护理人文关怀</Badge>
            <div className="mt-4 flex items-start gap-3 md:mt-5">
              <HeartHandshake className="mt-0.5 size-6 shrink-0 text-[#ddb474] md:mt-1 md:size-8" />
              <div>
                <h2 className="display-md text-xl md:text-[1.75rem]">训练有节奏，照护有回应。</h2>
                <p className="mt-2.5 text-xs leading-6 text-[#c9d6ce] md:mt-4 md:text-base md:leading-7">
                  疼痛、肿胀、睡眠和情绪变化都可以被记录、被看见，并及时交给护士判断。
                </p>
              </div>
            </div>
          </div>
          <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
            {carePromiseCards.map((item) => (
              <div key={item.title} className="rounded-[16px] bg-[#F9F9FB] p-3.5 md:rounded-xl md:border md:border-[var(--hairline)] md:bg-white/70 md:p-4 md:shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                <p className="text-sm font-semibold text-[#1C1C1E] md:text-base md:text-[#12211c]">{item.title}</p>
                <p className="mt-1.5 text-xs leading-5 text-[#636366] md:mt-2 md:text-sm md:leading-6 md:text-[#576860]">{item.description}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
        <Card className={panelClass}>
          <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold tracking-normal md:gap-3 md:text-3xl">
              <HeartPulse className="size-5 text-[#497a62] md:size-7" />
              家属须知
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 p-4 pt-1 text-sm leading-6 text-[#3A3A3C] md:space-y-3 md:p-6 md:pt-2 md:text-base md:leading-8 md:text-[#4d5c53]">
            <p>1. 训练前先问家人“今天哪里最不舒服”，再看切口、肿胀和疼痛变化。</p>
            <p>2. 家属的语气会影响康复信心，尽量用“我们一起试一点点”代替“你必须多练”。</p>
            <p>3. 若家人暂时不方便操作，家属可以代为查看数据、确认预约、阅读指导，并把担心写进预约需求。</p>
          </CardContent>
        </Card>

        <Card className={panelClass}>
          <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold tracking-normal md:gap-3 md:text-3xl">
              <Sparkles className="size-5 text-[#8f6427] md:size-7" />
              护理小贴士
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 p-4 pt-1 text-sm leading-6 text-[#3A3A3C] md:space-y-3 md:p-6 md:pt-2 md:text-base md:leading-8 md:text-[#4d5c53]">
            <p>• 训练后先让家人坐稳休息，再轻轻放松小腿和大腿前侧，不要按压切口。</p>
            <p>• 疼痛、焦虑或睡不好时，不要先责备“练得少”，先记录原因，再联系护士调整节奏。</p>
            <p>• 夜间起身时请先开灯、坐稳、缓慢站立，家属在旁边扶一把，比催促更安全。</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {careToolCards.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-all active:scale-[0.99] md:rounded-2xl md:border md:border-[var(--hairline)] md:bg-[#fdfbf7]/92 md:p-5 md:shadow-e3 md:hover:-translate-y-1 md:hover:border-[var(--hairline-strong)] md:hover:bg-white"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-ink-900 text-brass-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] transition group-hover:scale-105 md:size-12">
                <Icon className="size-5 md:size-6" />
              </span>
              <p className="mt-3 text-base font-semibold text-[#1C1C1E] md:mt-4 md:text-lg md:text-[#12211c]">{item.title}</p>
              <p className="mt-1 text-xs leading-5 text-[#636366] md:mt-2 md:text-sm md:leading-6 md:text-[#576860]">{item.description}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
