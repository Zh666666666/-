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

export function AccessibilityToggle() {
  const large = useSyncExternalStore(subscribe, isLarge, () => false);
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
