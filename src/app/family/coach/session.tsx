import { useEffect, useState } from "react";
import type { SensorLiveSummary } from "@/components/family/family-constants";
import { Button } from "@/components/ui/button";
import { advanceCoachRep, initialCoachState, type CoachExercise } from "@/lib/rehab-coach";
import { isLivePair, LIVE_WINDOW_MS, REFRESH_MS } from "@/lib/sensor-freshness";
import { speakChinese, stopSpeech } from "@/lib/speech";

const beats = {
  ankle: ["勾脚", "下踩"], quad: ["绷紧", "放松"], slide: ["弯腿", "放平"],
  seated: ["弯腿", "伸腿"], extension: ["伸直", "放松"], raise: ["抬腿", "放平"],
  chair: ["坐下", "起身"], squat: ["微蹲", "站直"], step: ["上阶", "下阶"],
};

function useLiveCoach(id: string, exercise: CoachExercise, enabled: boolean) {
  const [frame, setFrame] = useState<{ angle: number | null; reps: number; label: string }>({
    angle: null, reps: 0, label: "等待双传感器",
  });
  useEffect(() => {
    if (!enabled) return;
    let state = initialCoachState;
    let busy = false;
    let last = 0;
    let session = "";
    const controller = new AbortController();
    const { signal } = controller;
    const query = "?patientId=" + encodeURIComponent(id);
    const stream = new EventSource("/api/sensor-samples/stream" + query);
    function reset() {
      if (last) speakChinese("信号中断，请休息");
      last = 0;
      state = { ...initialCoachState, reps: state.reps };
      setFrame({ angle: null, reps: state.reps, label: "等待双传感器" });
    }
    async function refresh() {
      if (busy || signal.aborted || state.reps >= exercise.targetReps) return;
      busy = true;
      try {
        const response = await fetch("/api/sensor-samples" + query + "&limit=20", { signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const { latest, latestByPlacement }: SensorLiveSummary = await response.json();
        if (signal.aborted) return;
        const { THIGH, SHANK } = latestByPlacement;
        if (!latest || latest.patientId !== id || THIGH?.patientId !== id ||
            !isLivePair(THIGH, SHANK, Date.now()) || latest.kneeAngleMode !== "DUAL_SENSOR" ||
            ![THIGH.gatewaySampleId, SHANK?.gatewaySampleId].includes(latest.gatewaySampleId) ||
            latest.flexionAngle === null || !Number.isFinite(latest.flexionAngle) ||
            latest.flexionAngle < 0 || latest.flexionAngle > 180) return reset();
        const time = Date.parse(latest.recordedAt);
        const key = THIGH.sessionId + ":" + THIGH.placementRevision;
        if (last && (session !== key || time - last > LIVE_WINDOW_MS)) reset();
        if (time <= last) return;
        session = key;
        last = time;
        state = advanceCoachRep(state, latest.flexionAngle, time, exercise);
        const [bend, release] = beats[exercise.id];
        const label = state.phase === "HOLDING" ? "稳住 " + state.remaining + " 秒" :
          "慢慢" + (state.phase === "RETURNING" ? release : bend);
        setFrame({ angle: latest.flexionAngle, reps: state.reps, label });
        if (state.cue) speakChinese(state.phase === "HOLDING" && state.remaining === exercise.holdSeconds
          ? "稳住" : state.cue.replace("放平", release).replace("弯腿", bend));
        if (state.reps >= exercise.targetReps) stream.close();
      } catch {
        if (!signal.aborted) reset();
      } finally { busy = false; }
    }
    let pending = false;
    stream.addEventListener("sample", () => { pending = true; });
    stream.onerror = reset;
    void refresh();
    const timer = window.setInterval(() => {
      if (state.reps >= exercise.targetReps) return;
      if (last && Date.now() - last > LIVE_WINDOW_MS) reset();
      if (pending && !busy) {
        pending = false;
        void refresh();
      }
    }, REFRESH_MS);
    return () => {
      controller.abort();
      stream.close();
      clearInterval(timer);
    };
  }, [enabled, exercise, id]);
  return frame;
}

export function Session({ exercise, patientId, live, stop }: {
  exercise: CoachExercise; patientId: string; live: boolean; stop: () => void;
}) {
  const frame = useLiveCoach(patientId, exercise, live);
  const [elapsed, setElapsed] = useState(0);
  const { holdSeconds, targetReps, targetAngleDeg } = exercise;
  const cycle = holdSeconds + 6;
  const tick = elapsed % cycle;
  const reps = live ? frame.reps : Math.floor(elapsed / cycle);
  const done = reps >= targetReps;
  const [bend, release] = beats[exercise.id];
  const beat = tick < 3 ? [bend, "二", "三"][tick] : tick < cycle - 3 ?
    (tick === 3 ? "稳住" : String(cycle - 3 - tick)) : [release, "二", "三"][tick - cycle + 3];
  const progress = live ? (frame.angle ?? 0) / targetAngleDeg :
    Math.min(1, (tick + 1) / 3, (cycle - tick - 1) / 3);
  useEffect(() => {
    if (live) return;
    if (done) return speakChinese("很好，本组完成，请休息");
    speakChinese(beat);
    const timer = setTimeout(() => setElapsed(value => value + 1), 1000);
    return () => clearTimeout(timer);
  }, [beat, elapsed, live, done]);
  useEffect(() => {
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [stop]);
  useEffect(() => () => stopSpeech(), []);
  return <section ref={node => { if (node && !node.dataset.focused) {
    node.dataset.focused = "true";
    node.scrollIntoView({ block: "center" });
  } }} className="rounded-3xl bg-white p-5 text-center">
    <h2 className="text-xl font-bold">{exercise.title}</h2>
    <p>{live ? "双传感角度 · 目标 " + targetAngleDeg + "°" : "无传感节拍 · 仅计节拍次数"}</p>
    <div className="relative mx-auto my-4 aspect-square w-full max-w-60">
      <svg viewBox="0 0 120 120" className="-rotate-90" fill="none" strokeWidth="8">
        <circle cx="60" cy="60" r="54" stroke="#eef2f7" />
        <circle cx="60" cy="60" r="54" pathLength="100" stroke="#008468" strokeLinecap="round"
          strokeDasharray={100 * Math.min(1, done ? 1 : progress) + " 100"} className="transition-all" />
      </svg>
      <div className="absolute inset-0 grid place-content-center">
        <strong className="text-4xl">{done ? "完成" : live ? frame.angle === null ? "—" : Math.round(frame.angle) + "°" :
          tick < 3 ? tick + 1 : tick < cycle - 3 ? cycle - 3 - tick + " 秒" : tick - cycle + 4}</strong>
        <span className="mt-2 text-xl">{done ? "休息一下" : live ? frame.label :
          tick < 3 ? "慢慢" + bend : tick < cycle - 3 ? "稳住" : "慢慢" + release}</span>
      </div>
    </div>
    <p className="text-xl font-semibold">已完成 {reps} / {targetReps} 次</p>
    <p className="my-3 text-left text-base text-rose-800">{exercise.stopRule}</p>
    <Button className="min-h-14 w-full rounded-2xl text-xl" onClick={stop}>{done ? "结束本组" : "停止跟练"}</Button>
  </section>;
}
