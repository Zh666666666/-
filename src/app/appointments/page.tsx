"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarClock, CheckCircle2, ChevronLeft, ClipboardList, HeartHandshake, Radio, Settings2, XCircle } from "lucide-react";

import { StatusNotice } from "@/components/status-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toDatetimeLocal } from "@/lib/appointment-time";
import type { UserRole } from "@/lib/auth";
import { subscribeToSharedTables, removeRealtimeChannel } from "@/lib/realtime";
import type { AppointmentItem, AppointmentStatus, DashboardData, ProfileItem } from "@/lib/rehab";
import { supabase } from "@/lib/supabase";

async function readJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("Request failed");
  return response.json();
}

function statusLabel(status: AppointmentStatus) {
  return status === "PENDING" ? "待确认" : status === "CONFIRMED" ? "已确认" : status === "CANCELLED" ? "已取消" : "已拒绝";
}

const appointmentCareSteps = [
  "说清楚：哪里疼、什么时候肿、训练后有什么变化。",
  "不用怕打扰：拿不准的照护问题，本来就应该交给专业护士一起判断。",
  "等回复时：先暂停让家人明显不舒服的动作，保持电话畅通。",
];

function AppointmentManageDialog({ appointment, onSubmit }: { appointment: AppointmentItem; onSubmit: (id: string, status: AppointmentStatus, scheduledTime: string | null, responseNote: string) => Promise<void> }) {
  const [status, setStatus] = useState<AppointmentStatus>("CONFIRMED");
  const [scheduledTime, setScheduledTime] = useState(toDatetimeLocal(new Date(Date.now() + 2 * 60 * 60_000)));
  const [responseNote, setResponseNote] = useState("已安排骨科康复护士上门，请保持电话畅通。我们会先听家属描述，再查看膝关节肿胀、疼痛、步态和训练记录，一起把后续照护节奏定下来。");
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState(false);

  async function submit() {
    setSaving(true);
    setError(false);
    try {
      await onSubmit(appointment.id, status, scheduledTime, responseNote);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="elder"><Settings2 className="size-5" />处理预约</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <Badge variant="warning" className="w-fit">待确认预约</Badge>
          <DialogTitle>{appointment.patientName} 上门护理安排</DialogTitle>
          <DialogDescription>{appointment.description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Button variant={status === "CONFIRMED" ? "elder" : "outline"} onClick={() => setStatus("CONFIRMED")}><CheckCircle2 className="size-5" />确认并安排</Button>
            <Button variant={status === "REJECTED" ? "destructive" : "outline"} onClick={() => setStatus("REJECTED")}><XCircle className="size-5" />拒绝预约</Button>
          </div>
          {status === "CONFIRMED" && (
            <label>安排时间（本地时间）
              <Input type="datetime-local" value={scheduledTime} onChange={(event) => setScheduledTime(event.target.value)} />
            </label>
          )}
          {error && <StatusNotice tone="error">预约处理失败，请检查安排时间并重试。</StatusNotice>}
          <Textarea value={responseNote} onChange={(event) => setResponseNote(event.target.value)} placeholder="填写护士回复" />
          <Button size="lg" variant="elder" onClick={submit} disabled={saving || (status === "CONFIRMED" && !scheduledTime)}>{saving ? "正在保存" : "保存处理结果"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AppointmentsPage() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [listFailed, setListFailed] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [syncMode, setSyncMode] = useState<"realtime" | "polling" | "connecting">("connecting");
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [expectedTime, setExpectedTime] = useState("");
  const [description, setDescription] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; message: string } | null>(null);

  async function loadAppointments() {
    try {
      const data = await readJson<AppointmentItem[]>("/api/appointments");
      if (!Array.isArray(data)) throw new Error("Invalid appointments");
      setAppointments(data);
      setListFailed(false);
    } catch {
      setListFailed(true);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadProfile() {
      try {
        const { role } = await readJson<{ role: UserRole | null }>("/api/auth/role");
        if (role !== "family" && role !== "nurse") throw new Error("Missing role");
        if (role === "family") {
          const [dashboard, profile] = await Promise.all([
            readJson<DashboardData>("/api/dashboard"),
            readJson<ProfileItem | null>("/api/profile"),
          ]);
          const patient = profile?.patientId
            ? dashboard.patients.find(item => item.id === profile.patientId)
            : dashboard.patients.length === 1 ? dashboard.patients[0] : null;
          if (!patient?.name || (profile && profile.role !== "family")) throw new Error("Missing patient");
          if (cancelled) return;
          setPatientName(patient.name);
          setPatientPhone(profile?.phone?.trim() || patient.phone?.trim() || "");
          setExpectedTime(toDatetimeLocal(new Date(Date.now() + 24 * 60 * 60_000)));
        }
        if (!cancelled) setRole(role);
      } catch {
        if (!cancelled) setProfileFailed(true);
      }
    }
    loadProfile();
    return () => { cancelled = true; };
  }, [attempt]);

  useEffect(() => {
    loadAppointments();
    if (!supabase) {
      setSyncMode("polling");
      const timer = window.setInterval(loadAppointments, 3500);
      return () => window.clearInterval(timer);
    }

    const channel = subscribeToSharedTables("appointments", loadAppointments, ["profiles", "appointments"], (status) => setSyncMode(status === "SUBSCRIBED" ? "realtime" : "connecting"));

    return () => {
      removeRealtimeChannel(channel);
    };
  }, []);

  async function submitAppointment() {
    setSubmitting(true);
    setNotice(null);
    try {
      const response = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientName, patientPhone, expectedTime: new Date(expectedTime).toISOString(), description }),
      });
      if (response.status === 400) {
        setNotice({ tone: "error", message: "请检查联系电话（7 至 15 位数字）、期望时间和预约说明。" });
        return;
      }
      if (!response.ok) throw new Error("Appointment submission failed");
      setDescription("");
      setNotice({ tone: "success", message: "预约已提交，请等待护士确认。" });
      await loadAppointments();
    } catch {
      setNotice({ tone: "error", message: "预约提交失败，请稍后重试。" });
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelAppointment(appointment: AppointmentItem) {
    const time = new Date(appointment.expectedTime).toLocaleString("zh-CN");
    if (!window.confirm(`确认取消 ${time} 的上门护理预约？取消后如有需要，请重新预约。`)) return;
    setCancelling(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/appointments/${appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CANCELLED" }),
      });
      if (response.ok) {
        setAppointments(rows => rows.map(row => row.id === appointment.id ? { ...row, status: "CANCELLED" } : row));
        setNotice({ tone: "success", message: "预约已取消。" });
      } else if (response.status === 409) {
        setNotice({ tone: "error", message: "预约已处理，无法取消，请查看最新状态。" });
      } else throw new Error();
    } catch {
      setNotice({ tone: "error", message: "取消失败，请核对预约状态后重试。" });
    } finally {
      await loadAppointments();
      setCancelling(false);
    }
  }

  async function updateAppointment(id: string, status: AppointmentStatus, scheduledTime: string | null, responseNote: string) {
    const response = await fetch(`/api/appointments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        nurseName: "刘护士",
        scheduledTime: status === "CONFIRMED" && scheduledTime ? new Date(scheduledTime).toISOString() : null,
        responseNote,
      }),
    });

    if (!response.ok) throw new Error("Appointment update failed");
    await loadAppointments();
    setNotice({ tone: "success", message: "预约处理结果已保存。" });
  }

  return (
    <main className="min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-10 md:pb-10 md:pt-6">
      <section className="mx-auto max-w-6xl space-y-4 md:space-y-6">
        {/* 移动端：极简 Apple 顶栏（首屏直接进入提交表单或预约单列表） */}
        <header className="md:hidden">
          <Link href="/browse" className="-ml-1 inline-flex items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70">
            <ChevronLeft className="size-4.5" />
            浏览
          </Link>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <h1 className="text-[1.75rem] font-bold tracking-tight text-[#1C1C1E]">预约护理</h1>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8E8E93]">
              <span className={`size-1.5 rounded-full ${syncMode === "realtime" ? "bg-[#34C759]" : "bg-[#FF9500]"}`} />
              {syncMode === "realtime" ? "实时同步" : "定时同步"}
            </span>
          </div>
          <p className="mt-0.5 text-[0.8125rem] text-[#636366]">疼痛、肿胀或训练动作拿不准时，直接提交让护士评估</p>
        </header>

        {/* 桌面与平板：保留原有顶栏 */}
        <header className="hidden flex-col gap-4 rounded-2xl border border-[var(--hairline)] bg-white p-6 shadow-e2 md:flex lg:flex-row lg:items-center lg:justify-between">
          <div>
            <Badge variant={syncMode === "realtime" ? "success" : "warning"} className="gap-2 px-3 py-1 text-sm">
              <Radio className="size-4" />
              {syncMode === "realtime" ? "预约实时同步" : syncMode === "polling" ? "定时同步" : "正在连接同步通道"}
            </Badge>
            <h1 className="display-md mt-4 text-[2rem]">预约上门护理</h1>
            <p className="mt-2 text-base leading-7 text-slate-600">当家属拿不准疼痛、肿胀、训练动作或照护方式时，可以直接把担心写下来，让护士更早介入评估。</p>
          </div>
          <Button asChild size="lg" variant="outline">
            <Link href={role === "nurse" ? "/nurse" : "/family"}>返回工作台</Link>
          </Button>
        </header>

        {profileFailed ? (
          <div role="alert" className="flex items-center gap-3">
            <StatusNotice tone="error">无法加载账户或关联患者资料，请确认患者绑定后重试。</StatusNotice>
            <Button onClick={() => { setProfileFailed(false); setAttempt(value => value + 1); }}>重试</Button>
          </div>
        ) : !role && <p role="status">正在加载预约资料…</p>}
        {listFailed && (
          <div role="alert" className="flex items-center gap-3">
            <StatusNotice tone="error">预约列表同步失败，请重试。</StatusNotice>
            <Button onClick={loadAppointments}>重试</Button>
          </div>
        )}
        {notice ? <StatusNotice tone={notice.tone}>{notice.message}</StatusNotice> : null}

        {role === "family" ? (
          <Card className="hidden border-[var(--hairline)] bg-gradient-to-br from-brass-100 via-white to-sage-50 md:block">
            <CardContent className="grid gap-4 p-5 md:grid-cols-[auto_1fr] md:p-6">
              <div className="flex size-14 items-center justify-center rounded-xl bg-brass-200 text-brass-800">
                <HeartHandshake className="size-7" />
              </div>
              <div>
                <Badge variant="warning" className="w-fit">家属求助说明</Badge>
                <p className="mt-3 text-lg font-semibold text-slate-900">把“不放心”写清楚，本身就是重要的护理信息。</p>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  {appointmentCareSteps.map((item) => (
                    <p key={item} className="rounded-2xl bg-white/85 px-4 py-3 text-sm leading-6 text-slate-700 shadow-e1">{item}</p>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {role === "family" ? (
          <Card className="rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:bg-white/90">
            <CardHeader className="p-4 pb-2 md:p-6 md:pb-3">
              <CardTitle className="flex items-center gap-2 text-lg md:gap-3 md:text-2xl"><CalendarClock className="size-5 text-[#007AFF] md:size-7 md:text-emerald-700" />提交预约</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 p-4 pt-2 md:grid-cols-2 md:gap-4 md:p-6 md:pt-2">
              <Input value={patientName} readOnly placeholder="家人姓名" className="h-11 rounded-[12px] md:h-10 md:rounded-md" />
              <Input value={patientPhone} onChange={(event) => setPatientPhone(event.target.value)} placeholder="家属联系电话" className="h-11 rounded-[12px] md:h-10 md:rounded-md" />
              <label className="space-y-1 text-xs font-medium text-[#636366] md:text-sm">期望时间（本地时间）
                <Input type="datetime-local" value={expectedTime} onChange={(event) => setExpectedTime(event.target.value)} className="h-11 rounded-[12px] md:h-10 md:rounded-md" />
              </label>
              <div className="md:col-span-2">
                <Textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="请写下哪里不舒服、最担心什么，方便护士提前准备" className="min-h-24 rounded-[12px] md:rounded-md" />
              </div>
              <Button className="rounded-[14px] md:col-span-2 md:rounded-lg" size="lg" variant="elder" onClick={submitAppointment} disabled={submitting || !patientPhone.trim() || !expectedTime || !description.trim()}>提交预约</Button>
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-3 md:gap-4">
          {appointments.map((appointment) => (
            <Card key={appointment.id} className="rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-xl md:border md:bg-white/90">
              <CardContent className="grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center md:gap-4 md:p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Badge variant={appointment.status === "PENDING" ? "warning" : appointment.status === "CONFIRMED" ? "success" : "destructive"}>{statusLabel(appointment.status)}</Badge>
                    <span className="text-lg font-medium">{appointment.patientName}</span>
                    <span className="text-sm text-slate-500">期望（本地时间）：{new Date(appointment.expectedTime).toLocaleString("zh-CN")}</span>
                  </div>
                  <p className="mt-3 leading-7 text-slate-700">{appointment.description}</p>
                  {appointment.responseNote ? <p className="mt-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">护士回复：{appointment.responseNote}</p> : null}
                  {appointment.scheduledTime ? <p className="mt-2 text-sm font-semibold text-emerald-700">安排时间（本地时间）：{new Date(appointment.scheduledTime).toLocaleString("zh-CN")}</p> : null}
                </div>
                {role === "family" && appointment.status === "PENDING" ? (
                  <Button variant="outline" disabled={cancelling} onClick={() => cancelAppointment(appointment)}>取消预约</Button>
                ) : role === "nurse" && appointment.status === "PENDING" ? (
                  <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
                    <AppointmentManageDialog appointment={appointment} onSubmit={updateAppointment} />
                  </div>
                ) : (
                  <ClipboardList className="hidden size-8 text-slate-300 md:block" />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </main>
  );
}
