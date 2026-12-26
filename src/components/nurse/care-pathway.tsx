import { ClipboardCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  type GuidanceTemplateKey,
  type SoapTemplateKey,
  nursingCarePrinciples,
  hospitalQualityModel,
  nurseQualityActions,
  guidanceTemplateOptions,
  soapTemplateOptions,
} from "@/components/nurse/nurse-templates";

const nursePanelClass = "rounded-xl border border-[var(--hairline)] bg-white text-[#12211c] shadow-e2";
const nurseQuietPanelClass = "rounded-md border border-[var(--hairline)] bg-[#fdfbf7]";
const nurseDarkPanelClass = "panel-ink grain rounded-xl border border-white/8 text-white shadow-e3 [&>*]:relative [&>*]:z-10";

export function CarePathway({ applyGuidanceTemplate, applySoapTemplate }: {
  applyGuidanceTemplate: (key: GuidanceTemplateKey) => void;
  applySoapTemplate: (key: SoapTemplateKey) => void;
}) {
  return (
    <div className="grid gap-3 md:gap-5">
      <Card className={cn(nursePanelClass, "family-view-enter max-md:bg-white bg-[#fcf4e4]") }>
        <CardHeader className="md:space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Badge>院内标准护理路径</Badge>
            <Badge className="bg-[#fbf1dd] text-[#6f4c1c]">病区培训 · 延续护理 · 质量追踪</Badge>
          </div>
          <CardTitle className="text-base md:display-md md:text-2xl">护士如何提升护理质量</CardTitle>
          <p className="max-w-4xl text-sm leading-5 md:leading-7 text-[#4d5c53] md:text-base">适用于病区巡查、出院随访和居家康复管理，帮助护理团队统一评估、处置、交接和复盘标准。</p>
        </CardHeader>
        <CardContent className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
          <div className="grid max-md:divide-y md:gap-3 md:grid-cols-4">
            {hospitalQualityModel.map((item) => (
              <div key={item.title} className="rounded-xl border border-[var(--hairline)] bg-white/70 p-4 max-md:rounded-none max-md:border-0 max-md:px-0 max-md:py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                <p className="font-semibold text-[#12211c]">{item.title}</p>
                <p className="mt-2 text-sm leading-6 text-[#576860]">{item.description}</p>
              </div>
            ))}
          </div>
          <div className={cn(nurseDarkPanelClass, "p-4")}>
            <p className="font-semibold text-[#ddb474]">护士日常使用路径</p>
            <div className="mt-2 grid gap-2 md:mt-3">
              {nurseQualityActions.map((item) => (
                <p key={item} className="rounded-2xl bg-white/10 px-3 py-2 text-sm leading-6 text-[#c9d6ce]">{item}</p>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-3">
        {nursingCarePrinciples.map((item) => (
          <div key={item.title} className={cn(nursePanelClass, "p-3 md:p-5")}>
            <p className="text-lg font-semibold text-[#12211c]">{item.title}</p>
            <p className="mt-2 text-sm leading-6 text-[#576860]">{item.description}</p>
          </div>
        ))}
      </div>

      <Card className={nursePanelClass}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base md:gap-3 md:text-3xl font-semibold tracking-normal">
            <ClipboardCheck className="hidden size-7 md:block text-[#497a62]" />
            为当前患者生成记录
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          <div className={cn(nurseQuietPanelClass, "md:p-4 max-md:border-0 max-md:bg-transparent")}>
            <p className="font-semibold text-[#12211c]">远程指导草稿</p>
            <div className="mt-2 grid gap-2 md:mt-3">
              {guidanceTemplateOptions.map((item) => (
                <button key={item.key} type="button" className="rounded-xl bg-ink-900 px-3 py-2 md:py-3 max-md:bg-slate-50 text-left text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors hover:bg-ink-800" onClick={() => applyGuidanceTemplate(item.key)}>
                  <span className="block text-sm font-semibold text-ink-900 md:text-white">{item.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-600 md:text-slate-300">{item.helper}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={cn(nurseQuietPanelClass, "md:p-4 max-md:border-0 max-md:bg-transparent")}>
            <p className="font-semibold text-[#12211c]">SOAP 记录草稿</p>
            <div className="mt-2 grid gap-2 md:mt-3">
              {soapTemplateOptions.map((item) => (
                <button key={item.key} type="button" className="rounded-xl bg-ink-900 px-3 py-2 md:py-3 max-md:bg-slate-50 text-left text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors hover:bg-ink-800" onClick={() => applySoapTemplate(item.key)}>
                  <span className="block text-sm font-semibold text-ink-900 md:text-white">{item.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-600 md:text-slate-300">{item.helper}</span>
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
