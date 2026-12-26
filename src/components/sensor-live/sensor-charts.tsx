import { useMemo } from "react";
import { Activity, AlertTriangle, Gauge } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { CardContent, CardHeader } from "@/components/ui/card";
import { DetailCard, DetailTitle } from "./detail-card";
import { formatClock } from "./display";
import type { LiveSnapshot } from "./live-snapshot";

export function SensorCharts({ live, loading }: { live: LiveSnapshot | null; loading: boolean }) {
  const metrics = live?.metrics;
  const waveform = useMemo(() => {
    const samples = [...(live?.samples ?? [])].reverse().slice(-30);
    return samples.map((sample) => ({
      time: formatClock(sample.recordedAt),
      flexion: sample.flexionAngle,
      pitch: sample.pitch,
      roll: sample.roll,
      conf: typeof sample.confidence === "number" ? sample.confidence * 100 : null,
    }));
  }, [live?.samples]);

  const clinicalSeries = useMemo(() => {
    return (live?.clinicalRecords ?? []).map((record) => ({
      time: formatClock(record.recordedAt),
      flexion: record.flexionAngle,
      source: record.source,
    }));
  }, [live?.clinicalRecords]);

  return (
    <div className="grid grid-cols-1 gap-3 md:gap-5 xl:grid-cols-[1.2fr_0.8fr]">
      <DetailCard>
        <CardHeader>
          <DetailTitle>
            <Gauge className="size-5 text-emerald-700" />
            原始样本波形（近 30 帧）
          </DetailTitle>
        </CardHeader>
        <CardContent className="relative h-56 md:h-72 min-w-0">
          {waveform.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              {loading ? "加载中…" : "等待 Android 网关上传 HARDWARE 样本"}
            </div>
          ) : (
            <div className="absolute inset-0 pt-1"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={waveform}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f2ebdf" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={24} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="flexion" name="膝角°" stroke="#2f6076" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="pitch" name="Pitch°" stroke="#2f7d5c" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="roll" name="Roll°" stroke="#E87BA4" strokeWidth={2.5} dot={false} />
              </LineChart>
            </ResponsiveContainer></div>
          )}
        </CardContent>
      </DetailCard>

      <DetailCard>
        <CardHeader>
          <DetailTitle>
            <Activity className="size-5 text-emerald-700" />
            本次弯曲趋势（每 10 秒取 P95）
          </DetailTitle>
        </CardHeader>
        <CardContent className="relative h-56 md:h-72 min-w-0">
          {clinicalSeries.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-slate-500">
              <AlertTriangle className="size-5 text-amber-600" />
              {metrics?.dataQuality.reasonCodes.includes("CALLBACK_DRIFT")
                ? "两路数据逐渐错开，已暂停显示趋势。"
                : "等待本次训练通过核对，并收齐完整的 10 秒双路数据。"}
            </div>
          ) : (
            <div className="absolute inset-0 pt-1"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={clinicalSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f2ebdf" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} minTickGap={20} />
                <YAxis tick={{ fontSize: 11 }} domain={[0, 150]} />
                <Tooltip />
                <Line type="linear" dataKey="flexion" name="弯曲角度 P95（°）" stroke="#12211c" strokeWidth={2.5} dot />
              </LineChart>
            </ResponsiveContainer></div>
          )}
        </CardContent>
      </DetailCard>
    </div>
  );
}
