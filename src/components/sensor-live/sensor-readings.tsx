import { Radio, Wifi } from "lucide-react";

import type { DevicePlacement, SensorSampleItem } from "@/lib/rehab";
import { isTrustedRealtimeSample } from "@/lib/sensor-freshness";
import { Badge } from "@/components/ui/badge";
import { CardContent, CardHeader } from "@/components/ui/card";
import { DetailCard, DetailTitle } from "./detail-card";
import { formatClock, formatNumber, placementLabels, sourceLabels } from "./display";

function AxisGrid({
  title,
  x,
  y,
  z,
  unit,
}: {
  title: string;
  x: number | null | undefined;
  y: number | null | undefined;
  z: number | null | undefined;
  unit: string;
}) {
  return (
    <div className="rounded-2xl bg-[#F2F2F7] p-2.5 md:border md:border-[var(--hairline)] md:bg-[#fdfbf7] md:p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-[#576860]">
        {title}
        <span className="ml-1 font-medium normal-case text-slate-400">({unit})</span>
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        {([
          ["X", x],
          ["Y", y],
          ["Z", z],
        ] as const).map(([label, value]) => (
          <div key={label} className="rounded-xl bg-white px-1 py-1.5 md:px-2 md:py-2 md:shadow-e1">
            <p className="text-[11px] font-semibold text-slate-400">{label}</p>
            <p className="mt-1 font-mono text-sm md:text-lg font-semibold tabular-nums text-[#12211c]">
              {formatNumber(value)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SensorCard({
  nowMs,
  placement,
  sample,
}: {
  nowMs: number;
  placement: DevicePlacement;
  sample: SensorSampleItem | null | undefined;
}) {
  const online = isTrustedRealtimeSample(sample, nowMs);

  return (
    <DetailCard>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <DetailTitle>
            <Radio className="size-5 text-emerald-700" />
            {placementLabels[placement]}传感器
          </DetailTitle>
          <Badge variant={online ? "success" : "outline"} className="gap-1">
            <Wifi className="size-3" />
            {online ? "实时更新" : sample ? "上次读数" : "暂无数据"}
          </Badge>
        </div>
        <p className="text-sm text-slate-500">
          帧时间 {formatClock(sample?.recordedAt)} · 来源 {sourceLabels[sample?.source ?? ""] ?? "--"}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <AxisGrid title="身体移动 / Acc" unit="g" x={sample?.ax} y={sample?.ay} z={sample?.az} />
        <AxisGrid title="转动速度 / Gyro" unit="°/s" x={sample?.gx} y={sample?.gy} z={sample?.gz} />
        <AxisGrid title="佩戴姿态 / Angle" unit="°" x={sample?.roll} y={sample?.pitch} z={sample?.yaw} />
      </CardContent>
    </DetailCard>
  );
}
