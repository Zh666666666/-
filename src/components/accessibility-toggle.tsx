"use client";

import { useSyncExternalStore } from "react";
import { Type } from "lucide-react";

const key = "tka-text-scale";

function isLarge() {
  return document.documentElement.dataset.textScale === "large";
}

function subscribe(update: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    document.documentElement.dataset.textScale = event.newValue === "large" ? "large" : "normal";
    update();
  }
  window.addEventListener(key, update);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(key, update);
    window.removeEventListener("storage", onStorage);
  };
}

function toggleScale() {
  const scale = isLarge() ? "normal" : "large";
  document.documentElement.dataset.textScale = scale;
  try {
    localStorage.setItem(key, scale);
  } catch {
    // Storage may be blocked. Keep the preference for the current document.
  }
  window.dispatchEvent(new Event(key));
}

export function AccessibilityToggle({ variant = "card" }: { variant?: "card" | "row" } = {}) {
  const large = useSyncExternalStore(subscribe, isLarge, () => false);
  if (variant === "row") {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={large}
        onClick={toggleScale}
        className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left text-[1rem] font-normal text-[#1C1C1E] active:bg-[#F2F2F7]/70"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#007AFF]/12 text-[#007AFF]">
          <Type aria-hidden className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block leading-snug">关怀大字模式</span>
          <span className="block text-xs text-[#8E8E93]">{large ? "已开启大字号显示" : "适合长辈浏览的放大字体"}</span>
        </span>
        <span
          aria-hidden
          className={`ml-auto flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 ${large ? "justify-end bg-[#34C759]" : "justify-start bg-[#E5E5EA]"}`}
        >
          <span className="size-6 rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.18)]" />
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={large}
      onClick={toggleScale}
      className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-hairline bg-white px-3 text-sm font-medium text-ink-900 hover:bg-sage-50 focus-visible:ring-2 focus-visible:ring-sage-600"
    >
      <Type aria-hidden className="size-5 text-sage-700" />
      关怀大字
      <span aria-hidden className={`ml-auto flex h-6 w-11 shrink-0 items-center rounded-full p-1 ${large ? "justify-end bg-sage-700" : "bg-slate-500"}`}>
        <span className="size-4 rounded-full bg-white" />
      </span>
    </button>
  );
}
