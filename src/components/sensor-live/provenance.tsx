import { AlertTriangle, CheckCircle2, Fingerprint } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { SensorSampleItem } from "@/lib/rehab";
import { endToEndLatency, isTrustedRealtimeSample } from "@/lib/sensor-freshness";
import { SampleId } from "./sample-id";
import { formatLatency, placementLabels } from "./display";

function ProvenanceRow({
  placement,
  sample,
  nowMs,
}: {
  placement: "THIGH" | "SHANK";
  sample: SensorSampleItem | null | undefined;
  nowMs: number;
}) {
  const endToEnd = endToEndLatency(sample, nowMs);
  const trusted = isTrustedRealtimeSample(sample, nowMs);

  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-1 md:gap-3 border-t border-slate-200 py-3 md:py-4 first:border-t-0 lg:grid-cols-[0.8fr_1.1fr_1fr_1fr_0.9fr] lg:items-center">
      <div className="flex items-center gap-2">
        {trusted ? <CheckCircle2 className="size-5 text-emerald-700" /> : <AlertTriangle className="size-5 text-amber-700" />}
        <div>
          <p className="font-medium text-[#12211c]">{placementLabels[placement]}</p>
          <p className="text-xs text-slate-500">样本 #{sample?.captureSequence ?? "--"}</p>
        </div>
      </div>
      <div>
        <p className="text-xs font-semibold text-slate-500">App / 网页共同样本 ID</p>
        <p className="mt-1 font-mono text-sm font-medium text-slate-800">
          <SampleId value={sample?.gatewaySampleId} />
        </p>
      </div>
      <div>
        <p className="text-xs font-semibold text-slate-500">手机采集 → 服务器</p>
        <p className="mt-1 font-mono font-medium text-slate-800">{formatLatency(sample?.ingestLatencyMs)}</p>
      </div>
      <div>
        <p className="text-xs font-semibold text-slate-500">采集 → 当前网页</p>
        <p className={`mt-1 font-mono font-medium ${trusted ? "text-emerald-700" : "text-amber-800"}`}>
          {formatLatency(endToEnd)}
        </p>
      </div>
      <Badge variant={trusted ? "success" : "warning"} className="w-fit">
        {trusted ? "2 秒内且数值一致" : sample ? "超时或待核验" : "等待样本"}
      </Badge>
    </div>
  );
}

export function Provenance({ thighSample, shankSample, nowMs, realtimeQualified }: {
  thighSample?: SensorSampleItem | null;
  shankSample?: SensorSampleItem | null;
  nowMs: number;
  realtimeQualified: boolean;
}) {
  return (
    <section className="rounded-[22px] bg-white px-4 py-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-none md:border md:border-[var(--hairline)] md:px-6 md:py-2 md:shadow-e1" aria-labelledby="provenance-title">
      <div className="flex flex-col gap-2 py-3 md:gap-3 md:py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
            <Fingerprint className="size-4" />
            实时链路凭证
          </p>
          <h2 id="provenance-title" className="mt-1 text-[17px] font-semibold md:text-xl md:font-medium text-[#12211c]">App、服务器与网页是否为同一帧</h2>
        </div>
        <Badge variant={realtimeQualified ? "success" : "warning"} className="w-fit px-3 py-1 text-sm">
          {realtimeQualified ? "双路上传及时" : "等待双传感器 2 秒内回执"}
        </Badge>
      </div>
      <ProvenanceRow placement="THIGH" sample={thighSample} nowMs={nowMs} />
      <ProvenanceRow placement="SHANK" sample={shankSample} nowMs={nowMs} />
      <p className="border-t border-slate-200 py-3 text-xs leading-5 text-slate-500">
        完整性规则：服务器按唯一样本 ID 接收，并把序号与 9 个 Acc / Gyro / Angle 数值原样回传；App 校验全部一致后才删除本地队列。网络或手机时钟异常会在这里直接显示，不会被算作实时。
      </p>
    </section>
  );
}
