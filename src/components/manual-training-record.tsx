"use client";

import { useState, type FormEvent } from "react";
import { ClipboardPlus } from "lucide-react";
import type { AlertItem, KneeDataPoint } from "@/lib/rehab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const fields = [
  ["flexionAngle", "实际弯曲角度（°）", 0, 150, 0.1],
  ["extensionAngle", "伸直角度（°）", -20, 40, 0.1],
  ["activityFrequency", "今日训练次数", 0, 300, 1],
  ["activityDuration", "今日训练总时长（分钟）", 0, 1440, 1],
  ["painScore", "本人疼痛评分（0 至 10）", 0, 10, 1],
] as const;

export function ManualTrainingRecord({ patientId, onSaved }: {
  patientId: string;
  onSaved: (record: KneeDataPoint, alert: AlertItem | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/knee-records", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...Object.fromEntries(data), source: "MANUAL", patientId }),
      });
      if (!response.ok) {
        setMessage(response.status === 403 ? "当前账号不能为此患者填写记录，请重新确认绑定。" : "未保存，请核对填写内容。");
        return;
      }
      const { record, alert } = await response.json();
      onSaved(record, alert);
      form.reset();
      setMessage(alert ? "已保存，已生成或关联复核提醒：" + alert.title : "已保存本次手工记录。");
    } catch {
      setMessage("无法确认保存结果，请刷新核对记录后再试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border-b border-[var(--hairline)] pb-3">
      <summary className="cursor-pointer py-2 font-medium text-[#305d49]">
        <ClipboardPlus className="mr-2 inline size-4" />手工补充训练记录
      </summary>
      <form onSubmit={submit} className="mt-3 space-y-4">
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          {fields.map(([name, label, min, max, step]) => (
            <label className="min-w-0 space-y-1 text-sm" key={name}>
              <span>{label}</span>
              <Input type="number" name={name} step={step} min={min} max={max} required />
            </label>
          ))}
        </fieldset>
        <Button disabled={busy} type="submit">{busy ? "保存中" : "保存记录"}</Button>
        <p role="status" className="text-sm">{message}</p>
      </form>
    </details>
  );
}
