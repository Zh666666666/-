"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HeartHandshake,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from "lucide-react";

import { cn } from "@/lib/utils";

const PRESETS = [
  { label: "伸直 0°", angle: 4 },
  { label: "坐位 75°", angle: 75 },
  { label: "目标 110°", angle: 110 },
] as const;

export function InteractiveKneeHero() {
  const [angle, setAngle] = useState(82);
  const [autoPlay, setAutoPlay] = useState(true);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) setAutoPlay(false);
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setAutoPlay(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!autoPlay) return;
    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      // Smooth physiological flexion-extension cycle between 8° and 112°
      const wave = 60 + 50 * Math.sin(elapsed * 0.85 - 0.3);
      setAngle(Math.round(wave * 10) / 10);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoPlay]);

  // Kinematic joint geometry in a 320x260 coordinate frame
  // Knee hinge pivot at (156, 134)
  const pivotX = 156;
  const pivotY = 134;
  const thighLen = 96;
  const shankLen = 104;

  // Thigh angled slightly upward-left (-162 deg from +x axis -> hip at top-left)
  const thighDeg = -164;
  const thighRad = (thighDeg * Math.PI) / 180;
  const hipX = pivotX + Math.cos(thighRad) * thighLen;
  const hipY = pivotY + Math.sin(thighRad) * thighLen;

  // Extension axis continues straight from hip -> knee (angle = thighDeg + 180 = +16 deg)
  // Flexion bends shank downward (clockwise in SVG y-down coordinates)
  const extDeg = thighDeg + 180; // +16 deg
  const shankDeg = extDeg + angle; // 0° => straight, 90° => bent down
  const shankRad = (shankDeg * Math.PI) / 180;
  const ankleX = pivotX + Math.cos(shankRad) * shankLen;
  const ankleY = pivotY + Math.sin(shankRad) * shankLen;

  // Sensor pod positions (midpoint on femur & tibia)
  const thighSensorX = pivotX + Math.cos(thighRad) * 56;
  const thighSensorY = pivotY + Math.sin(thighRad) * 56;
  const shankSensorX = pivotX + Math.cos(shankRad) * 58;
  const shankSensorY = pivotY + Math.sin(shankRad) * 58;

  // Swept sector arc between extension axis and current shank vector
  const arcR = 46;
  const extRad = (extDeg * Math.PI) / 180;
  const arcStartX = pivotX + Math.cos(extRad) * arcR;
  const arcStartY = pivotY + Math.sin(extRad) * arcR;
  const arcEndX = pivotX + Math.cos(shankRad) * arcR;
  const arcEndY = pivotY + Math.sin(shankRad) * arcR;
  const largeArc = angle > 180 ? 1 : 0;
  const sectorPath =
    angle > 1
      ? `M ${pivotX} ${pivotY} L ${arcStartX.toFixed(1)} ${arcStartY.toFixed(1)} A ${arcR} ${arcR} 0 ${largeArc} 1 ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)} Z`
      : "";
  const arcStrokePath =
    angle > 1
      ? `M ${arcStartX.toFixed(1)} ${arcStartY.toFixed(1)} A ${arcR} ${arcR} 0 ${largeArc} 1 ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)}`
      : "";

  const progress = Math.min(100, Math.round((angle / 110) * 100));
  const stageText = angle >= 105 ? "达到阶段目标" : angle >= 70 ? "有效主动屈膝" : "伸直归零区间";
  const stageColor = angle >= 105 ? "text-emerald-300" : angle >= 70 ? "text-sky-300" : "text-slate-300";

  return (
    <div className="relative overflow-hidden rounded-[28px] border border-white/[0.12] bg-gradient-to-b from-white/[0.08] via-white/[0.04] to-white/[0.02] p-4 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-2xl sm:p-6">
      {/* Subtle radial spotlight behind hinge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 size-64 rounded-full bg-cyan-400/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-10 size-56 rounded-full bg-teal-400/15 blur-3xl"
      />

      {/* Top telemetry HUD bar */}
      <div className="relative z-10 flex items-center justify-between gap-2 text-[0.6875rem] font-medium">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-emerald-300">
          <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
          DUAL BT50 · 50Hz
        </span>
        <button
          type="button"
          onClick={() => setAutoPlay((v) => !v)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3.5 py-1.5 text-white/85 transition-colors hover:bg-white/[0.14] hover:text-white"
        >
          {autoPlay ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {autoPlay ? "暂停演示" : "自动演示"}
        </button>
      </div>

      {/* Main biomechanical interactive SVG stage */}
      <div className="relative z-10 mt-2 grid items-center gap-3 sm:grid-cols-[1.15fr_0.85fr]">
        <div className="relative mx-auto w-full max-w-[320px]">
          <svg
            viewBox="0 0 320 262"
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`双传感器膝关节屈曲实时生物力学模型，当前角度 ${angle.toFixed(1)} 度`}
          >
            <defs>
              <linearGradient id="heroBoneGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#E2E8F0" stopOpacity="0.98" />
                <stop offset="100%" stopColor="#64748B" stopOpacity="0.85" />
              </linearGradient>
              <linearGradient id="heroArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#2DD4BF" />
                <stop offset="100%" stopColor="#38BDF8" />
              </linearGradient>
              <radialGradient id="heroJointGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.55" />
                <stop offset="60%" stopColor="#0EA5E9" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Precision concentric protractor reticle */}
            <circle cx={pivotX} cy={pivotY} r="94" fill="none" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 5" />
            <circle cx={pivotX} cy={pivotY} r="68" fill="none" stroke="rgba(255,255,255,0.08)" />
            <circle cx={pivotX} cy={pivotY} r="46" fill="none" stroke="rgba(56,189,248,0.16)" strokeDasharray="2 4" />

            {/* Tick marks around knee */}
            {[0, 30, 60, 90, 120].map((deg) => {
              const rad = ((extDeg + deg) * Math.PI) / 180;
              const x1 = pivotX + Math.cos(rad) * 63;
              const y1 = pivotY + Math.sin(rad) * 63;
              const x2 = pivotX + Math.cos(rad) * 71;
              const y2 = pivotY + Math.sin(rad) * 71;
              const lx = pivotX + Math.cos(rad) * 82;
              const ly = pivotY + Math.sin(rad) * 82;
              return (
                <g key={deg}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" />
                  <text
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="rgba(255,255,255,0.42)"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                  >
                    {deg}°
                  </text>
                </g>
              );
            })}

            {/* Extension baseline dashed axis */}
            <line
              x1={pivotX}
              y1={pivotY}
              x2={pivotX + Math.cos(extRad) * 96}
              y2={pivotY + Math.sin(extRad) * 96}
              stroke="rgba(255,255,255,0.18)"
              strokeDasharray="4 4"
              strokeWidth="1.2"
            />

            {/* Swept luminous flexion sector */}
            {sectorPath ? <path d={sectorPath} fill="url(#heroArcGrad)" opacity="0.22" /> : null}
            {arcStrokePath ? (
              <path
                d={arcStrokePath}
                fill="none"
                stroke="url(#heroArcGrad)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            ) : null}

            {/* Ambient glow at knee center */}
            <circle cx={pivotX} cy={pivotY} r="36" fill="url(#heroJointGlow)" />

            {/* Femur (Thigh) biomechanical strut */}
            <line
              x1={hipX}
              y1={hipY}
              x2={pivotX}
              y2={pivotY}
              stroke="url(#heroBoneGrad)"
              strokeWidth="16"
              strokeLinecap="round"
            />
            <line
              x1={hipX}
              y1={hipY}
              x2={pivotX}
              y2={pivotY}
              stroke="rgba(15,23,42,0.45)"
              strokeWidth="4"
              strokeLinecap="round"
            />

            {/* Tibia (Shank) biomechanical strut */}
            <line
              x1={pivotX}
              y1={pivotY}
              x2={ankleX}
              y2={ankleY}
              stroke="url(#heroBoneGrad)"
              strokeWidth="14"
              strokeLinecap="round"
            />
            <line
              x1={pivotX}
              y1={pivotY}
              x2={ankleX}
              y2={ankleY}
              stroke="rgba(15,23,42,0.45)"
              strokeWidth="3.5"
              strokeLinecap="round"
            />

            {/* Knee prosthetic titanium pivot */}
            <circle cx={pivotX} cy={pivotY} r="13" fill="#0B1220" stroke="#38BDF8" strokeWidth="2.5" />
            <circle cx={pivotX} cy={pivotY} r="5" fill="#2DD4BF" />

            {/* Hip & Ankle end joints */}
            <circle cx={hipX} cy={hipY} r="6" fill="#1E293B" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
            <circle cx={ankleX} cy={ankleY} r="5.5" fill="#1E293B" stroke="rgba(56,189,248,0.6)" strokeWidth="1.5" />

            {/* THIGH BT50 IMU Pod */}
            <g transform={`translate(${thighSensorX.toFixed(1)}, ${thighSensorY.toFixed(1)})`}>
              <circle r="13" fill="rgba(45,212,191,0.18)" />
              <rect x="-11" y="-7" width="22" height="14" rx="4.5" fill="#0F172A" stroke="#2DD4BF" strokeWidth="1.6" />
              <circle cx="0" cy="0" r="2.4" fill="#2DD4BF" />
              <text x="0" y="-14" textAnchor="middle" fill="#5EEAD4" fontSize="9" fontWeight="600" fontFamily="ui-monospace, monospace">
                IMU-1 大腿
              </text>
            </g>

            {/* SHANK BT50 IMU Pod */}
            <g transform={`translate(${shankSensorX.toFixed(1)}, ${shankSensorY.toFixed(1)})`}>
              <circle r="13" fill="rgba(56,189,248,0.22)" />
              <rect x="-11" y="-7" width="22" height="14" rx="4.5" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.6" />
              <circle cx="0" cy="0" r="2.4" fill="#38BDF8" />
              <text x="16" y="4" textAnchor="start" fill="#7DD3FC" fontSize="9" fontWeight="600" fontFamily="ui-monospace, monospace">
                IMU-2 小腿
              </text>
            </g>
          </svg>
        </div>

        {/* Live Numeric HUD Panel */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-black/35 p-4">
          <div>
            <p className="text-[0.6875rem] font-medium uppercase tracking-[0.12em] text-white/45">
              Real-Time Flexion
            </p>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="tabular bg-gradient-to-b from-white via-white to-sky-200 bg-clip-text text-[2.5rem] font-bold leading-none tracking-tight text-transparent sm:text-[2.625rem]">
                {angle.toFixed(1)}°
              </span>
              <span className="shrink-0 whitespace-nowrap text-xs font-medium text-white/45">/ 110°</span>
            </div>
            <p className={cn("mt-1.5 text-xs font-semibold", stageColor)}>{stageText}</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[0.6875rem] text-white/55">
              <span>阶段目标完成度</span>
              <span className="tabular font-mono text-white/85">{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-sky-400 transition-[width] duration-75"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3 font-mono text-[0.6875rem]">
            <div>
              <span className="block text-white/40">PAIR GAP</span>
              <span className="mt-0.5 block font-semibold text-emerald-300">12 ms</span>
            </div>
            <div>
              <span className="block text-white/40">QUALITY</span>
              <span className="mt-0.5 block font-semibold text-sky-300">GOOD · 3D</span>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive scrubber + preset pills */}
      <div className="relative z-10 mt-4 space-y-2.5 border-t border-white/[0.08] pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="whitespace-nowrap text-white/55">拖动模拟屈膝</span>
          <div className="flex shrink-0 gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setAutoPlay(false);
                  setAngle(preset.angle);
                }}
                className={cn(
                  "inline-flex min-h-9 items-center whitespace-nowrap rounded-full px-3 py-1.5 text-[0.75rem] font-medium transition-all",
                  Math.abs(angle - preset.angle) < 4
                    ? "bg-white text-slate-950"
                    : "bg-white/[0.07] text-white/75 hover:bg-white/[0.15]",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={130}
          step={1}
          value={Math.round(angle)}
          aria-label="模拟膝关节屈曲角度"
          onChange={(event) => {
            setAutoPlay(false);
            setAngle(Number(event.target.value));
          }}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-cyan-400"
        />
      </div>
    </div>
  );
}

export function DualRolePreview() {
  const [view, setView] = useState<"family" | "nurse">("family");

  return (
    <div className="overflow-hidden rounded-[28px] border border-white/[0.10] bg-[#0B101B] p-5 text-white shadow-[0_24px_64px_-24px_rgba(0,0,0,0.6)] sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-400">Dual Workspace</p>
          <h3 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
            同一份数据，两套专属视角。
          </h3>
        </div>

        {/* Segmented role preview pill */}
        <div className="inline-flex self-start rounded-full border border-white/10 bg-white/[0.06] p-1">
          <button
            type="button"
            onClick={() => setView("family")}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-all duration-200",
              view === "family" ? "bg-white text-slate-950 shadow-sm" : "text-white/65 hover:text-white",
            )}
          >
            <HeartHandshake className="size-3.5" />
            家属端 · 摘要
          </button>
          <button
            type="button"
            onClick={() => setView("nurse")}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-all duration-200",
              view === "nurse" ? "bg-white text-slate-950 shadow-sm" : "text-white/65 hover:text-white",
            )}
          >
            <Stethoscope className="size-3.5" />
            护士端 · 病区
          </button>
        </div>
      </div>

      {/* Live interactive preview stage */}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {view === "family" ? (
          <>
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5">
              <div className="flex items-center justify-between text-xs text-white/55">
                <span className="inline-flex items-center gap-1.5 text-teal-300">
                  <Activity className="size-3.5" />
                  今日弯曲角度
                </span>
                <span>实时同步</span>
              </div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="tabular text-4xl font-bold text-white">94°</span>
                <span className="text-xs text-emerald-300">距目标 110° 还差 16°</span>
              </div>
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div className="h-full w-[85%] rounded-full bg-gradient-to-r from-teal-400 to-sky-400" />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.06] to-transparent p-5">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-teal-400/15 text-teal-300">
                  <Sparkles className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">护士远程指导已送达</p>
                  <p className="mt-1 text-xs leading-5 text-white/60">
                    「今天先做坐位屈膝 3 组，如疼痛超 6 分或肿胀加重请立即暂停并联系我。」
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.08] pt-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="size-3.5" />
                  一键确认已读并回传护士
                </span>
                <span className="text-white/40">已读回执留痕</span>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5">
              <div className="flex items-center justify-between text-xs text-white/55">
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <AlertTriangle className="size-3.5" />
                  高危预警队列 · 自动置顶
                </span>
                <span>0 遗漏</span>
              </div>
              <div className="mt-3.5 space-y-2.5">
                <div className="flex items-center justify-between rounded-xl bg-red-500/12 px-3 py-2 text-xs">
                  <span className="font-semibold text-white">王桂兰 · 康复 3 床</span>
                  <span className="tabular font-mono font-semibold text-red-300">79° / HIGH</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-white/[0.05] px-3 py-2 text-xs">
                  <span className="font-medium text-white/85">李建国 · 康复 8 床</span>
                  <span className="tabular font-mono text-emerald-300">106° / STABLE</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.06] to-transparent p-5">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sky-400/15 text-sky-300">
                  <ShieldCheck className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">原子事务处置与 SOAP 留痕</p>
                  <p className="mt-1 text-xs leading-5 text-white/60">
                    远程指导、上门排期、预警关闭在单次串行事务内完成，家属阅读回执实时同步到病区看板。
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-white/[0.08] pt-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-sky-300">
                  <Radio className="size-3.5" />
                  双传感器 3D 姿态在线复核
                </span>
                <span className="inline-flex items-center gap-1 text-white/40">
                  <Cpu className="size-3" />
                  质量门控
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
