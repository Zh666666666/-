"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, CheckCircle2, ChevronLeft, History, KeyRound, LogOut, Save, ShieldCheck, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AccessibilityToggle } from "@/components/accessibility-toggle";
import { LegalLinks } from "@/components/legal-links";
import { PatientAccessManager } from "@/components/patient-access-manager";
import { PatientMedicalRecord } from "@/components/patient-medical-record";
import type { ProfileItem, UserRole } from "@/lib/rehab";

type ProfileFormProps = { role: UserRole; title: string; backHref: string };
type Draft = Pick<ProfileItem, "role" | "name" | "phone" | "department" | "title" | "relationToPatient" | "notificationPreference">;

const defaults: Record<UserRole, Draft> = {
  family: { role: "family", name: "", phone: "", department: null, title: null, relationToPatient: "", notificationPreference: "IMPORTANT_ONLY" },
  nurse: { role: "nurse", name: "", phone: "", department: "", title: "", relationToPatient: null, notificationPreference: "ALL" },
};

export function ProfileForm({ role, title, backHref }: ProfileFormProps) {
  const [profile, setProfile] = useState<Draft>(defaults[role]);
  const [setup, setSetup] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const [access, setAccess] = useState<{ linked: boolean; patient: { primaryNurseName?: string | null } | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setSetup(new URLSearchParams(window.location.search).get("setup") === "1");
    fetch("/api/profile", { cache: "no-store" })
      .then(async (response) => response.ok ? response.json() as Promise<ProfileItem | null> : null)
      .then((data) => {
        if (!data) return;
        setContactSaved(Boolean(data.name.trim() && data.phone?.trim()));
        setProfile({
          role: data.role,
          name: data.name,
          phone: data.phone,
          department: data.department,
          title: data.title,
          relationToPatient: data.relationToPatient ?? "",
          notificationPreference: data.notificationPreference ?? "IMPORTANT_ONLY",
        });
      });
  }, []);

  function update<Key extends keyof Draft>(key: Key, value: Draft[Key]) {
    setProfile((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  async function save() {
    setSaving(true); setMessage(null);
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(profile),
      });
      const data = await response.json() as ProfileItem & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "资料保存失败");
      setContactSaved(Boolean(data.name.trim() && data.phone?.trim()));
      setMessage("资料已保存");
      setEditing(false);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "资料保存失败");
    } finally { setSaving(false); }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault(); setPasswordBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/auth/password/change", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json() as { error?: string; requiresReauthentication?: boolean };
      if (!response.ok) throw new Error(data.error ?? "密码修改失败");
      setCurrentPassword(""); setNewPassword("");
      if (data.requiresReauthentication) {
        window.location.assign("/login");
        return;
      }
      setMessage("密码修改成功，下次登录请使用新密码");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "密码修改失败");
    } finally { setPasswordBusy(false); }
  }

  async function logout() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok || (await response.json()).ok !== true) {
        setLogoutError("退出登录失败，请稍后重试。");
        return;
      }
      window.location.replace("/login");
    } catch {
      setLogoutError("未能确认退出成功，请检查网络后重试。");
    } finally {
      setLoggingOut(false);
    }
  }

  const steps = [
    { label: "完善联系方式", done: contactSaved, href: "#contact", hint: "在基本资料中填写姓名和电话并保存" },
    { label: "创建或关联患者档案", done: access?.linked, href: "#patient-access", hint: "自助建档或使用护士提供的关联码" },
    { label: "绑定主管护士", done: Boolean(access?.patient?.primaryNurseName), href: "#patient-access", hint: "建档后可输入归属码、连接设备或开始首次记录" },
  ];
  const currentStep = steps.findIndex(step => !step.done);

  return (
    <main className="min-h-screen bg-[#F2F2F7] px-4 pb-28 pt-4 text-[#1C1C1E] md:rehab-grid md:bg-canvas md:px-10 md:pb-10 md:pt-5">
      <section className="mx-auto max-w-5xl space-y-4 md:space-y-5">
        {/* 移动端：极简 Apple 顶栏 */}
        <header className="md:hidden">
          <Link href={backHref} className="-ml-1 inline-flex items-center gap-0.5 text-[0.9375rem] font-medium text-[#007AFF] active:opacity-70">
            <ChevronLeft className="size-4.5" />
            摘要
          </Link>
          <h1 className="mt-1 text-[1.75rem] font-bold tracking-tight text-[#1C1C1E]">{role === "family" ? "个人资料与档案" : "护士资料"}</h1>
          <p className="mt-0.5 text-xs text-[#636366]">
            {role === "family" ? "联系人资料与患者病历分开保存，患者档案与主管护士共享" : "维护你的联系方式与执业信息"}
          </p>
        </header>

        {/* 桌面与平板：保留原顶栏 */}
        <header className="hidden flex-col gap-4 rounded-xl border border-[var(--hairline)] bg-white p-6 shadow-e2 md:flex md:flex-row md:items-center md:justify-between">
          <div>
            <Badge variant="success" className="gap-2"><UserRound className="size-4" />{role === "family" ? "家属账号" : "护士账号"}</Badge>
            <h1 className="display-md mt-3 text-3xl">{title}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {role === "family" ? "账号联系人资料与患者病历分开保存；下方患者档案会与主管护士共享。" : "维护你的联系方式和工作信息；你只会看到由归属码绑定给你的患者。"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><Link href={backHref}>返回工作台</Link></Button>
            <Button variant="outline" onClick={logout} disabled={loggingOut}><LogOut className="size-4" />{loggingOut ? "正在退出" : "退出登录"}</Button>
          </div>
        </header>
        <div className="hidden md:block">
          <AccessibilityToggle />
        </div>
        {logoutError && <p role="alert" className="text-sm text-red-700">{logoutError}</p>}

        {message ? <p className="flex items-center gap-2 rounded-lg border border-[rgba(47,125,92,0.20)] bg-[var(--success-soft)] px-3.5 py-2.5 text-[0.8125rem] font-medium leading-5 text-emerald-800"><CheckCircle2 className="size-4 shrink-0" />{message}</p> : null}

        {role === "family" && (setup || access?.linked === false) && (
          <Card className="bg-white/95">
            <CardHeader><CardTitle>康复入门 · {steps.filter(step => step.done).length}/3 已完成</CardTitle></CardHeader>
            <CardContent>
              <ol className="grid gap-3 md:grid-cols-3">
                {steps.map((step, index) => (
                  <li key={step.label}>
                    <a href={step.href} className="block h-full rounded-lg border border-slate-200 p-3 text-sm hover:bg-emerald-50 aria-[current=step]:border-emerald-600" aria-current={index === currentStep ? "step" : undefined}>
                      <span className="font-semibold">{index + 1}. {step.label}</span>
                      <span className="ml-2 text-xs text-emerald-800">{step.done ? "已完成" : index === currentStep ? "当前步骤" : "待完成"}</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-600">{step.hint}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
          <Card id="contact" className="scroll-mt-6 bg-white/95">
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2"><UserRound className="size-6 text-emerald-700" />基本资料</CardTitle>
              <Button variant={editing ? "secondary" : "outline"} onClick={() => setEditing((value) => !value)}>{editing ? "取消" : "编辑"}</Button>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field label={role === "family" ? "账号使用人姓名" : "护士姓名"} value={profile.name} disabled={!editing} onChange={(value) => update("name", value)} />
              <Field label="联系电话" value={profile.phone ?? ""} disabled={!editing} onChange={(value) => update("phone", value)} />
              {role === "family" ? <>
                <Field label="与患者关系" value={profile.relationToPatient ?? ""} disabled={!editing} onChange={(value) => update("relationToPatient", value)} />
                <SelectField label="消息通知" value={profile.notificationPreference ?? "IMPORTANT_ONLY"} disabled={!editing} onChange={(value) => update("notificationPreference", value)} options={[
                  ["IMPORTANT_ONLY", "只通知需要关注的情况"],
                  ["ALL", "全部训练与提醒"],
                  ["NONE", "暂不接收通知"],
                ]} />
              </> : <>
                <Field label="科室" value={profile.department ?? ""} disabled={!editing} onChange={(value) => update("department", value)} />
                <Field label="职称" value={profile.title ?? ""} disabled={!editing} onChange={(value) => update("title", value)} />
              </>}
              <div className="md:col-span-2 flex justify-end">
                <Button onClick={save} disabled={!editing || saving}><Save className="size-4" />{saving ? "正在保存" : "保存资料"}</Button>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card className="bg-white/95">
              <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-6 text-emerald-700" />账号安全</CardTitle></CardHeader>
              <CardContent>
                <form className="space-y-3" onSubmit={changePassword}>
                  <Field label="当前密码" type="password" value={currentPassword} disabled={false} onChange={setCurrentPassword} />
                  <Field label="新密码" type="password" value={newPassword} disabled={false} onChange={setNewPassword} />
                  <p className="text-xs text-slate-500">至少 12 位，包含字母和数字。</p>
                  <Button className="w-full" variant="outline" disabled={passwordBusy}>{passwordBusy ? "正在修改" : "修改密码"}</Button>
                </form>
              </CardContent>
            </Card>

            <Card className="hidden bg-white/95 md:block">
              <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-6 text-emerald-700" />常用功能</CardTitle></CardHeader>
              <CardContent className="grid gap-2">
                <Button asChild variant="outline" className="justify-start"><Link href={`${backHref}/history`}><History className="size-4" />查看训练历史</Link></Button>
                <Button asChild variant="outline" className="justify-start"><Link href="/appointments"><Bell className="size-4" />预约与提醒</Link></Button>
                <div className="mt-2 flex items-start gap-2 bg-slate-50 p-3 text-xs leading-5 text-slate-600"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-700" />患者身份、过敏史和既往史保存在统一档案中；主管护士与家属读取的是同一份最新资料。</div>
              </CardContent>
            </Card>
          </div>
        </div>

        {role === "family" ? <PatientMedicalRecord role="family" /> : null}
        <PatientAccessManager role={role} onAccess={setAccess} />
        <AccountRights />
        <LegalLinks newTab />
      </section>
    </main>
  );
}

function AccountRights() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function deactivate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/deactivate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      const data = await response.json();
      if (!response.ok || data.ok !== true) {
        setError(data.error ?? "注销失败，请稍后重试。");
        return;
      }
      window.location.replace("/login");
    } catch {
      setError("未能确认注销结果，请检查网络和登录状态。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="bg-white/95">
      <CardHeader><CardTitle>数据权利与账号注销</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm leading-6 text-slate-600">副本包含本人资料和授权范围内的患者档案、训练记录、护理指导与预约。请在可信设备上下载并妥善保管。</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline"><a href="/api/account/export" download>下载 JSON 数据副本</a></Button>
          <Dialog open={open} onOpenChange={value => {
            if (busy) return;
            setError("");
            setOpen(value);
          }}>
            <DialogTrigger asChild><Button variant="destructive">注销账号</Button></DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>确认注销账号？</DialogTitle>
                <DialogDescription>仅本地注册账号可注销。注销后无法再登录或通过重置密码恢复，家属关联和已签发的网关凭据将失效。临床病历与审计日志将依法保留。护士请先移交患者。</DialogDescription>
              </DialogHeader>
              <form className="grid gap-4" onSubmit={deactivate}>
                <label className="space-y-2 text-sm">当前密码<Input required type="password" name="currentPassword" autoComplete="current-password" /></label>
                <label className="space-y-2 text-sm">请输入“确认注销”<Input required name="confirmation" pattern="确认注销" autoComplete="off" /></label>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
                  <Button type="submit" variant="destructive" disabled={busy}>{busy ? "正在注销" : "确认注销"}</Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </CardContent>
    </Card>
  );
}

function Field({ label, value, onChange, disabled, type = "text" }: { label: string; value: string; disabled: boolean; type?: string; onChange: (value: string) => void }) {
  return <label className="space-y-2"><span className="text-sm font-semibold text-slate-600">{label}</span><Input type={type} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></label>;
}

function SelectField({ label, value, options, onChange, disabled }: { label: string; value: string; options: Array<[string, string]>; disabled: boolean; onChange: (value: string) => void }) {
  return <label className="space-y-2"><span className="text-sm font-semibold text-slate-600">{label}</span><select className="h-11 w-full border border-slate-200 bg-white px-3 text-sm disabled:opacity-50" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}
