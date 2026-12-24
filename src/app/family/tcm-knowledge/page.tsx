"use client";

import Link from "next/link";
import { useState } from "react";
import { BookOpenCheck, ChevronDown, ChevronLeft, Flower2, HeartHandshake, Home, Soup, Sparkles, Star, ThermometerSun, Waves } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const tcmCareRituals = ["问感受：今天最难受的是哪里", "稳节奏：先少量多次，不硬撑", "护尊严：帮忙前先征得同意", "给盼头：记录一个比昨天好的地方"];

const knowledgeItems = [
  {
    title: "膝关节穴位按摩",
    subtitle: "血海、阳陵泉、足三里等穴位调护",
    icon: Sparkles,
    iconBg: "bg-[#0F766E]/10 text-[#0F766E]",
    content: "术后稳定期可在专业人员指导下轻柔按揉血海、阳陵泉、足三里、阴陵泉等穴位。每处 1-2 分钟，以局部酸胀但不疼痛为宜，有助于改善局部气血运行、缓解肌肉紧张。切勿直接按压切口、红肿热痛区域或明显肿胀部位。",
    careTip: "陪护提示：按摩前先把手搓热，问一句“这个力度可以吗”，让家人觉得被尊重而不是被摆弄。",
  },
  {
    title: "热敷与中药熏洗",
    subtitle: "温通经络，注意避开急性肿胀期",
    icon: ThermometerSun,
    iconBg: "bg-[#FF9500]/12 text-[#C93400]",
    content: "热敷和中药熏洗适合切口愈合良好、无明显发热红肿时使用。可选择温热毛巾或遵医嘱使用活血通络类熏洗方，温度以 38-42℃ 为宜，每次 15-20 分钟。若出现疼痛加重、皮肤发红或渗液，应立即停止。",
    careTip: "陪护提示：热敷时每 5 分钟看一次皮肤颜色，顺便陪家人聊几句，缓解等待时的紧张。",
  },
  {
    title: "食疗推荐",
    subtitle: "杜仲、桑寄生、黑豆、山药等调养思路",
    icon: Soup,
    iconBg: "bg-[#34C759]/12 text-[#248A3D]",
    content: "康复期饮食宜重视优质蛋白、钙质和健脾益肾类食材。可在医生指导下搭配杜仲、桑寄生、黑豆、山药、枸杞等食材煲汤。合并高血压、糖尿病、肾病或正在服药者，应先咨询医生，避免药食冲突。",
    careTip: "陪护提示：不要用“多吃才恢复快”施压，可以说“今天先吃一点舒服的，我们慢慢补回来”。",
  },
  {
    title: "情志调养",
    subtitle: "稳定情绪，减少疼痛敏感和康复焦虑",
    icon: HeartHandshake,
    iconBg: "bg-[#FF2D55]/10 text-[#D70015]",
    content: "术后疼痛和活动受限容易引发焦虑，建议保持规律作息、适度晒太阳、进行腹式呼吸和舒缓音乐放松。家属可每日给予正向反馈，帮助患者记录角度进步和训练完成情况，增强康复信心。",
    careTip: "陪护提示：家人说“我是不是恢复得太慢”时，先回应情绪，再谈训练：“你已经很努力了，我们把今天能做的一点点做好。”",
  },
  {
    title: "功能锻炼注意事项",
    subtitle: "循序渐进，避免暴力压腿和过度训练",
    icon: Waves,
    iconBg: "bg-[#007AFF]/10 text-[#007AFF]",
    content: "功能锻炼应遵循少量多次、循序渐进原则。坐位屈膝、踝泵、股四头肌等长收缩需按护士指导执行。疼痛超过 6 分、膝关节明显肿胀或训练后持续不适时，应减少强度并联系医护人员。",
    careTip: "陪护提示：训练时少催促、多陪数节奏，看到皱眉或屏气就停下来问感受。",
  },
  {
    title: "日常起居调护",
    subtitle: "防跌倒、防受凉，保持居家动线安全",
    icon: Home,
    iconBg: "bg-[#5856D6]/10 text-[#5856D6]",
    content: "居家环境应保持地面干燥、防滑，夜间预留照明，常用物品放在易取位置。膝部注意保暖但避免长时间高温刺激。上下楼梯遵循健侧先上、患侧先下的原则，必要时使用助行器或扶手。",
    careTip: "陪护提示：把安全改造说成“让家里更好走”，不要让家人觉得自己成了负担。",
  },
];

export default function TcmKnowledgePage() {
  const [openIndex, setOpenIndex] = useState(-1);
  const [filter, setFilter] = useState("ALL");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [learned, setLearned] = useState<string[]>([]);

  function toggle(list: string[], setList: (value: string[]) => void, title: string) {
    setList(list.includes(title) ? list.filter((item) => item !== title) : [...list, title]);
  }

  const filteredItems = knowledgeItems.filter((item) => {
    if (filter === "FAVORITE") {
      return favorites.includes(item.title);
    }

    if (filter === "LEARNED") {
      return learned.includes(item.title);
    }

    return true;
  });

  return (
    <main className="min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-10 md:pb-10 md:pt-6">
      <section className="mx-auto max-w-6xl space-y-4 md:space-y-6">
        {/* 移动端：极简 Apple 顶栏 + 分段筛选 */}
        <header className="space-y-3 md:hidden">
          <div>
            <Link href="/browse" className="-ml-1 inline-flex items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70">
              <ChevronLeft className="size-4.5" />
              浏览
            </Link>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <h1 className="text-[1.75rem] font-bold tracking-tight text-[#1C1C1E]">康复科普</h1>
              <span className="text-xs font-medium text-[#8E8E93]">已学 {learned.length}/{knowledgeItems.length}</span>
            </div>
            <p className="mt-0.5 text-[0.8125rem] text-[#636366]">TKA 术后调护参考，具体方案请遵医嘱</p>
          </div>

          <div className="grid grid-cols-3 gap-0.5 rounded-[12px] bg-[#E5E5EA]/75 p-1">
            {[
              ["ALL", `全部 ${knowledgeItems.length}`],
              ["FAVORITE", `收藏 ${favorites.length}`],
              ["LEARNED", `已学 ${learned.length}`],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={cn(
                  "rounded-[9px] py-1.5 text-[0.8125rem] font-medium transition-all",
                  filter === value ? "bg-white text-[#1C1C1E] shadow-[0_1px_3px_rgba(0,0,0,0.08)]" : "text-[#636366]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {/* 移动端：Apple Health 单层分组手风琴列表（彻底告别 6 个巨型方框） */}
        <div className="overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] divide-y divide-[#F2F2F7] md:hidden">
          {filteredItems.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[#8E8E93]">当前筛选下暂无条目</p>
          ) : (
            filteredItems.map((item) => {
              const index = knowledgeItems.findIndex((entry) => entry.title === item.title);
              const Icon = item.icon;
              const open = openIndex === index;
              const favored = favorites.includes(item.title);
              const done = learned.includes(item.title);

              return (
                <div key={item.title}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenIndex(open ? -1 : index)}
                    className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-[#F2F2F7]/60"
                  >
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-[11px]", item.iconBg)}>
                      <Icon className="size-[19px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[0.9375rem] font-semibold text-[#1C1C1E]">{item.title}</span>
                        {favored ? <Star className="size-3.5 shrink-0 fill-[#FF9500] text-[#FF9500]" /> : null}
                        {done ? <BookOpenCheck className="size-3.5 shrink-0 text-[#34C759]" /> : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[0.75rem] text-[#8E8E93]">{item.subtitle}</span>
                    </span>
                    <ChevronDown className={cn("size-4 shrink-0 text-[#C7C7CC] transition-transform duration-200", open && "rotate-180 text-[#007AFF]")} />
                  </button>

                  {open ? (
                    <div className="space-y-2.5 bg-[#F9F9FB] px-4 pb-4 pt-3 text-[0.875rem] leading-6 text-[#3A3A3C]">
                      <p>{item.content}</p>
                      <p className="rounded-[12px] bg-[#0F766E]/[0.07] px-3 py-2 text-[0.8125rem] leading-5 text-[#115E59]">{item.careTip}</p>
                      <div className="flex gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => toggle(favorites, setFavorites, item.title)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                            favored ? "bg-[#FF9500]/15 text-[#C93400]" : "bg-white text-[#3A3A3C] ring-1 ring-black/8",
                          )}
                        >
                          <Star className="size-3.5" />
                          {favored ? "已收藏" : "收藏"}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggle(learned, setLearned, item.title)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                            done ? "bg-[#34C759]/15 text-[#248A3D]" : "bg-[#007AFF] text-white",
                          )}
                        >
                          <BookOpenCheck className="size-3.5" />
                          {done ? "已学习" : "标记已学"}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {/* 桌面与平板：原有完整视图（保留） */}
        <header className="hidden overflow-hidden rounded-2xl border border-[var(--hairline)] bg-gradient-to-br from-white via-sage-50 to-brass-100 p-8 shadow-e2 md:block">
          <div className="flex items-center justify-between gap-5">
            <div>
              <Badge variant="success" className="gap-2 px-3 py-1 text-sm">
                <Flower2 className="size-4" />
                中医康复知识专区
              </Badge>
              <h1 className="display-md mt-4 text-[2rem]">TKA 术后中医康复调护</h1>
              <p className="mt-3 max-w-3xl text-base leading-8 text-slate-600">内容用于康复宣教和日常调护参考，也提醒家属在照护身体的同时照护情绪。具体治疗方案需结合医嘱、切口恢复情况和个人体质。</p>
            </div>
            <Button asChild size="lg" variant="outline">
              <Link href="/family">返回家属端</Link>
            </Button>
          </div>
        </header>

        <Card className="hidden border-[var(--hairline)] bg-white/90 md:block">
          <CardContent className="grid gap-3 p-5 md:grid-cols-4">
            {tcmCareRituals.map((item) => (
              <div key={item} className="rounded-xl bg-brass-100 px-4 py-3 text-sm leading-6 text-brass-800">
                <p className="font-semibold">{item.split("：")[0]}</p>
                <p className="mt-0.5">{item.split("：")[1]}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="hidden border-[var(--hairline)] bg-white/90 md:block">
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={filter === "ALL" ? "elder" : "outline"} onClick={() => setFilter("ALL")}>全部 {knowledgeItems.length}</Button>
              <Button size="sm" variant={filter === "FAVORITE" ? "elder" : "outline"} onClick={() => setFilter("FAVORITE")}><Star className="size-4" />收藏 {favorites.length}</Button>
              <Button size="sm" variant={filter === "LEARNED" ? "elder" : "outline"} onClick={() => setFilter("LEARNED")}><BookOpenCheck className="size-4" />已学习 {learned.length}</Button>
            </div>
            <p className="text-sm font-semibold text-slate-500">学习进度 {learned.length}/{knowledgeItems.length}</p>
          </CardContent>
        </Card>

        <div className="hidden gap-4 md:grid md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const index = knowledgeItems.findIndex((entry) => entry.title === item.title);
            const Icon = item.icon;
            const open = openIndex === index;
            const favored = favorites.includes(item.title);
            const done = learned.includes(item.title);

            return (
              <Card key={item.title} className={cn("bg-white/90 transition-all", open ? "border-emerald-300 shadow-e3 shadow-emerald-950/10" : "hover:border-emerald-200")}>
                <button className="w-full text-left" onClick={() => setOpenIndex(open ? -1 : index)}>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-4">
                      <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                        <Icon className="size-5" />
                      </span>
                      <div className="flex items-center gap-2">
                        {favored ? <Badge variant="warning">已收藏</Badge> : null}
                        {done ? <Badge variant="success">已学习</Badge> : null}
                        <ChevronDown className={cn("size-5 text-slate-400 transition-transform", open ? "rotate-180" : "")} />
                      </div>
                    </div>
                    <CardTitle className="text-xl">{item.title}</CardTitle>
                    <p className="text-sm leading-6 text-slate-500">{item.subtitle}</p>
                  </CardHeader>
                </button>
                {open ? (
                  <CardContent className="space-y-3">
                    <p className="rounded-xl bg-emerald-50 p-4 text-sm leading-7 text-emerald-950">{item.content}</p>
                    <p className="rounded-xl bg-brass-100 p-4 text-sm leading-6 text-brass-800">{item.careTip}</p>
                    <div className="flex gap-2">
                      <Button size="sm" variant={favored ? "secondary" : "outline"} onClick={() => toggle(favorites, setFavorites, item.title)}>
                        <Star className="size-4" />
                        {favored ? "取消收藏" : "收藏"}
                      </Button>
                      <Button size="sm" variant={done ? "elder" : "outline"} onClick={() => toggle(learned, setLearned, item.title)}>
                        <BookOpenCheck className="size-4" />
                        {done ? "已学习" : "标记已学习"}
                      </Button>
                    </div>
                  </CardContent>
                ) : null}
              </Card>
            );
          })}
        </div>
      </section>
    </main>
  );
}
