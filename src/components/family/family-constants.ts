import { Activity, BookOpenCheck, CalendarClock, FileText, HeartHandshake, Home, Smartphone } from "lucide-react";

import type { SensorSampleItem } from "@/lib/rehab";

export type UploadState = "idle" | "syncing" | "synced" | "error";
export type FamilyWorkspace = "today" | "data" | "nurse" | "care";

export type SensorLiveSummary = {
  latest: SensorSampleItem | null;
  latestByPlacement: Partial<Record<"THIGH" | "SHANK", SensorSampleItem | null>>;
  sampleCount: number;
  dualActive: boolean;
};

export const familyWorkspaces: Array<{ value: FamilyWorkspace; label: string; helper: string; icon: typeof Activity }> = [
  { value: "today", label: "今日陪伴", helper: "先做最重要的事", icon: HeartHandshake },
  { value: "data", label: "数据趋势", helper: "护膝与训练记录", icon: Activity },
  { value: "nurse", label: "护士建议", helper: "分析、预警、指导", icon: FileText },
  { value: "care", label: "照护工具", helper: "预约、资料、学习", icon: Home },
];

export const carePromiseCards = [
  {
    title: "先看见人，再看见数值",
    description: "角度、频次和疼痛分只是提醒，护士会同时关注家人的表情、睡眠、害怕和坚持。",
  },
  {
    title: "让家属知道怎么做",
    description: "指导内容会写清楚今天做什么、做到什么程度、什么情况需要暂停并联系护士。",
  },
  {
    title: "不让家属独自扛着",
    description: "异常预警、上门护理和远程指导会形成闭环，家属不是旁观者，而是被支持的照护伙伴。",
  },
];

export const companionPlan = [
  "先问一句疼不疼、累不累",
  "训练前确认地面防滑和护具位置",
  "训练后看肿胀、补水、夸一句今天的坚持",
];

export const careToolCards = [
  {
    title: "预约上门护理",
    description: "疼痛、肿胀、陪练拿不准时，把担心直接交给护士判断。",
    href: "/appointments",
    icon: CalendarClock,
  },
  {
    title: "指导建议记录",
    description: "查看护士已同步的远程指导，方便家属照着做、照着说。",
    href: "/family/guidance",
    icon: FileText,
  },
  {
    title: "设备绑定",
    description: "确认智能护膝连接状态，避免家属误以为数据丢失。",
    href: "/family/devices",
    icon: Smartphone,
  },
  {
    title: "中医康复知识",
    description: "学习按摩、热敷、情志调护和居家安全的温和照护方法。",
    href: "/family/tcm-knowledge",
    icon: BookOpenCheck,
  },
];

export const panelClass = "rounded-[22px] border-0 bg-white text-[#12211c] shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:border-[var(--hairline)] md:shadow-e2";
export const quietPanelClass = "rounded-[16px] border border-black/[0.05] bg-[#F9F9FB] md:rounded-lg md:border-[var(--hairline)] md:bg-[var(--surface-2)]";
export const darkPanelClass = "panel-ink grain rounded-[18px] border border-white/8 text-white shadow-e3 md:rounded-xl [&>*]:relative [&>*]:z-10";
