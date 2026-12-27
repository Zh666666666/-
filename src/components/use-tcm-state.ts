"use client";

import { useCallback, useEffect, useState } from "react";
import type { TcmState } from "@/lib/tcm-data";

export function useTcmState(patientId?: string) {
  const [state, setState] = useState<TcmState>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, cache: "no-store" as const };
    async function load() {
      let id = patientId;
      if (!id) {
        const profile = await fetch("/api/profile", options);
        if (!profile.ok) throw new Error("无法读取患者档案");
        id = (await profile.json())?.patientId;
        if (!id) throw new Error("请先绑定患者档案");
      }
      const query = new URLSearchParams({ patientId: id, kind: "TCM_CHECKIN", view: "protocol" });
      const response = await fetch("/api/clinical-checkins?" + query, options);
      if (!response.ok) throw new Error("暂时无法读取调护与快筛记录");
      const next = await response.json();
      if (!controller.signal.aborted) {
        setState(next);
        setError("");
      }
    }
    load().catch(cause => {
      if (controller.signal.aborted) return;
      setState(undefined);
      setError(cause instanceof TypeError ? "网络异常，请重试" : cause.message);
    });
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [patientId, revision, refresh]);
  return { state: patientId && state?.patientId !== patientId ? undefined : state, error, refresh };
}
