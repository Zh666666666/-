import type { SensorSampleItem } from "@/lib/rehab";
import { CardContent, CardHeader } from "@/components/ui/card";
import { DetailCard, DetailTitle } from "./detail-card";
import { SampleId } from "./sample-id";
import { formatClock, formatNumber, placementLabels, sourceLabels } from "./display";

export function RecentFrames({ samples }: { samples: SensorSampleItem[] }) {
  return (
    <DetailCard>
      <CardHeader>
        <DetailTitle>最近原始帧</DetailTitle>
      </CardHeader>
      <CardContent>
        <div
          role="region"
          aria-label="最近原始帧"
          tabIndex={0}
          className="max-w-full overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth"
        >
          <table className="min-w-full whitespace-nowrap text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2">时间</th>
                <th className="px-2 py-2">App 样本</th>
                <th className="px-2 py-2">位置</th>
                <th className="px-2 py-2">来源</th>
                <th className="px-2 py-2">Acc XYZ</th>
                <th className="px-2 py-2">Gyro XYZ</th>
                <th className="px-2 py-2">Angle R/P/Y</th>
                <th className="px-2 py-2">膝角</th>
                <th className="px-2 py-2">网关置信值</th>
                <th className="px-2 py-2">模式</th>
              </tr>
            </thead>
            <tbody>
              {samples.slice(0, 12).map((sample) => (
                <tr key={sample.id} className="border-b border-slate-100 font-mono text-[12px]">
                  <td className="px-2 py-2">{formatClock(sample.recordedAt)}</td>
                  <td className="px-2 py-2">
                    #{sample.captureSequence ?? "--"} / <SampleId value={sample.gatewaySampleId} />
                  </td>
                  <td className="px-2 py-2">{placementLabels[sample.placement]}</td>
                  <td className="px-2 py-2">{sourceLabels[sample.source] ?? sample.source}</td>
                  <td className="px-2 py-2">
                    {formatNumber(sample.ax)}/{formatNumber(sample.ay)}/{formatNumber(sample.az)}
                  </td>
                  <td className="px-2 py-2">
                    {formatNumber(sample.gx)}/{formatNumber(sample.gy)}/{formatNumber(sample.gz)}
                  </td>
                  <td className="px-2 py-2">
                    {formatNumber(sample.roll)}/{formatNumber(sample.pitch)}/{formatNumber(sample.yaw)}
                  </td>
                  <td className="px-2 py-2">{formatNumber(sample.flexionAngle)}</td>
                  <td className="px-2 py-2">{formatNumber(sample.confidence, 2)}</td>
                  <td className="px-2 py-2">{sample.kneeAngleMode ?? "--"}</td>
                </tr>
              ))}
              {samples.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-slate-500">
                    <p className="sticky left-0 w-fit max-w-[calc(100vw-4rem)] whitespace-normal text-center md:mx-auto">暂无原始帧。手机连接传感器后点“开始采集上传”。</p>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </CardContent>
    </DetailCard>
  );
}
