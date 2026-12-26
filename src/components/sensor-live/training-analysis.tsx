import { BrainCircuit, Loader2 } from "lucide-react";

import type { AiAnalysisItem } from "@/lib/rehab";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader } from "@/components/ui/card";
import { DetailCard, DetailTitle } from "./detail-card";
import { formatClock } from "./display";
import type { LiveSnapshot } from "./live-snapshot";

export function TrainingAnalysis({ session, calibrated, analysisReady, analyzing, analysis, runAnalysis }: {
  session: LiveSnapshot["session"];
  calibrated: boolean;
  analysisReady: boolean;
  analyzing: boolean;
  analysis: AiAnalysisItem | null;
  runAnalysis: () => void;
}) {
  return (
    <DetailCard>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <DetailTitle>
            <BrainCircuit className="size-5 text-emerald-700" />
            本次训练分析
          </DetailTitle>
          <p className="mt-2 text-sm text-slate-500">
            {analysisReady ? "将重新核对本次训练已上传的全部双路数据，结果供护理人员复核。"
              : session?.status === "ABORTED" ? "本次训练已中止，不能生成分析。"
              : !session ? "等待手机上传本次训练。"
              : !calibrated ? "请先在手机上确认大腿和小腿的设备位置，并完成校准。"
              : "请检查两只设备是否同步，并确认已记录完整的弯曲和伸直动作。"}
          </p>
        </div>
        <Button className="max-md:h-11 max-md:rounded-2xl" disabled={analyzing || !analysisReady} onClick={runAnalysis}>
          {analyzing ? <Loader2 className="size-4 animate-spin" /> : <BrainCircuit className="size-4" />}
          {analyzing ? "正在分析" : "运行分析"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {analysis ? (
          <div className="space-y-3 rounded-2xl border border-[rgba(60,101,82,0.16)] bg-emerald-50/60 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{analysis.provider}</Badge>
              <span className="text-sm text-slate-500">{formatClock(analysis.createdAt)}</span>
              <span className="text-sm font-semibold text-slate-700">
                屈曲 {analysis.flexionAngle.toFixed(0)}° · 疼痛 {analysis.painScore}/10
              </span>
            </div>
            <div>
              <p className="text-sm font-medium text-[#12211c]">评估</p>
              <p className="mt-1 text-sm leading-7 text-slate-700">{analysis.report}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-[#12211c]">建议</p>
              <p className="mt-1 text-sm leading-7 text-slate-700">{analysis.recommendation}</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">本次训练暂无分析报告。</p>
        )}
      </CardContent>
    </DetailCard>
  );
}
