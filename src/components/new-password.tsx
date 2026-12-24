"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

import { Input } from "@/components/ui/input";

export function useResendCountdown() {
  const [countdown, setCountdown] = useState(0);
  useEffect(() => {
    if (!countdown) return;
    const timer = window.setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);
  return { countdown, startCountdown: () => setCountdown(60) };
}

export function NewPassword({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (password: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const rules = [
    ["12–72 位", value.length >= 12 && value.length <= 72],
    ["英文字母", /[A-Za-z]/.test(value)],
    ["数字", /\d/.test(value)],
  ] as const;

  return (
    <div>
      <label htmlFor="new-password" className="mb-1.5 block text-[0.8125rem] font-medium text-[#4d5c53]">{label}</label>
      <div className="relative">
        <Input id="new-password" type={visible ? "text" : "password"} autoComplete="new-password"
          minLength={12} maxLength={72} pattern="(?=.*[A-Za-z])(?=.*[0-9]).*"
          value={value} onChange={(event) => onChange(event.target.value)}
          aria-describedby="password-rules" className="pr-12" required />
        <button type="button" aria-label={visible ? "隐藏密码" : "显示密码"}
          onClick={() => setVisible(!visible)} className="absolute inset-y-0 right-0 grid w-11 place-items-center">
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <ul id="password-rules" aria-live="polite" className="mt-2 flex flex-wrap gap-3 text-xs">
        {rules.map(([text, met]) => (
          <li key={text} className={met ? "text-[var(--success)]" : "text-[var(--muted-foreground)]"}>
            <span aria-hidden="true">{met ? "✓" : "○"} </span>
            <span className="sr-only">{met ? "已满足" : "未满足"}</span>{text}
          </li>
        ))}
      </ul>
    </div>
  );
}
