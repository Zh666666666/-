import { useRef, useState } from "react";
import { RefreshCw, Search, X, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { daysAfterSurgery, type DashboardData, type PatientSummary } from "@/lib/rehab";
import { cn } from "@/lib/utils";
import { PatientDetailDialog } from "@/components/nurse/patient-detail-dialog";

function riskVariant(level: PatientSummary["riskLevel"]) {
  if (level === "HIGH") {
    return "destructive" as const;
  }

  if (level === "MEDIUM") {
    return "warning" as const;
  }

  return "success" as const;
}

const riskLabels = { ALL: "全部", HIGH: "高危", MEDIUM: "中危", LOW: "低危" } as const;
type RiskFilter = keyof typeof riskLabels;

function normalize(value: string) {
  return value.replace(/\s/g, "").toLowerCase();
}

export function PatientList({ dashboard, selectedPatient, onSelect, onRefresh, collapsible, expanded, onToggle }: {
  collapsible: boolean;
  expanded: boolean;
  onToggle: () => void;
  dashboard: DashboardData;
  selectedPatient: PatientSummary | null;
  onSelect: (id: string) => void;
  onRefresh: () => void;
}) {
  const { patients, records, alerts, nursingRecords, aiAnalyses } = dashboard;
  const [query, setQuery] = useState("");
  const [risk, setRisk] = useState<RiskFilter>("ALL");
  const search = useRef<HTMLInputElement>(null);
  const term = normalize(query);
  const matches = patients.filter(patient =>
    normalize(patient.name).includes(term) || normalize(patient.roomNumber ?? "").includes(term)
  );
  const counts = { ALL: matches.length, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const patient of matches) counts[patient.riskLevel]++;
  const visible = matches.filter(patient => risk === "ALL" || patient.riskLevel === risk);

  function clearSearch() {
    setQuery("");
    search.current?.focus();
  }

  return (
    <section aria-label="患者列表" className="min-w-0 self-start rounded-[20px] bg-white shadow-sm md:rounded-xl md:border md:border-hairline">
      {collapsible && (
        <div className="flex items-center gap-1 whitespace-nowrap px-3 text-xs xl:hidden">
          <div className="flex min-w-0 items-center">
            <span className="shrink-0 text-slate-600">当前患者：</span>
            <strong className="truncate">{selectedPatient?.name ?? "未选择"}</strong>
            {selectedPatient && (
              <span className="ml-1 truncate text-slate-600">· {selectedPatient.roomNumber || "居家"}</span>
            )}
          </div>
          {selectedPatient && (
            <Badge variant={riskVariant(selectedPatient.riskLevel)} className="shrink-0 px-1.5">
              {riskLabels[selectedPatient.riskLevel]}
            </Badge>
          )}
          <button type="button" aria-expanded={expanded} aria-controls="patient-options" onClick={onToggle}
            className="ml-auto min-h-11 shrink-0 font-medium text-blue-700">
            {expanded ? "收起列表" : "切换患者"}（共 {patients.length} 位）
          </button>
        </div>
      )}
      <div id="patient-options" className={cn(collapsible && !expanded && "hidden xl:block")}>
      <div className="space-y-2 border-b border-hairline p-3">
        <div className="flex items-center gap-2 px-1">
          <UsersRound className="hidden size-5 text-sage-700 md:block" />
          <h2 className="font-semibold">患者列表</h2>
          <span className="ml-auto text-xs text-slate-500">{patients.length} 位在管</span>
          <button type="button" onClick={onRefresh} className="flex items-center gap-1 rounded-full bg-[#F2F2F7] px-3 py-1.5 text-xs text-blue-700 md:hidden">
            <RefreshCw className="size-3" />刷新
          </button>
        </div>
        <div className="relative">
          <Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" />
          <Input ref={search} aria-label="搜索姓名或床号" placeholder="搜索姓名或床号"
            className="h-9 border-transparent bg-[#F2F2F7] px-9 text-base shadow-none md:h-9"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query && (
            <button type="button" aria-label="清空搜索" onClick={clearSearch} className="absolute inset-y-0 right-0 grid size-9 place-items-center text-slate-600">
              <X className="size-4" />
            </button>
          )}
        </div>
        <div role="group" aria-label="风险等级" className="grid grid-cols-4 gap-1">
          {(Object.keys(riskLabels) as RiskFilter[]).map(level => (
            <button key={level} type="button" aria-pressed={risk === level} onClick={() => setRisk(level)}
              className={cn("min-h-9 rounded-full text-xs font-medium tabular-nums transition-colors",
                risk === level ? "bg-ink-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
              {riskLabels[level]} {counts[level]}
            </button>
          ))}
        </div>
        {selectedPatient && !visible.some(patient => patient.id === selectedPatient.id) && (
          <p className="text-xs text-slate-600">当前患者 {selectedPatient.name} 不在筛选结果中</p>
        )}
      </div>
      {visible.length === 0 && (
        <div className="space-y-2 py-6 text-center text-sm text-slate-600">
          <p role="status">没有符合条件的患者</p>
          <Button size="sm" variant="outline" onClick={() => { setRisk("ALL"); clearSearch(); }}>清空筛选</Button>
        </div>
      )}
      <div className="divide-y divide-[#F2F2F7]">
        {visible.map((patient) => {
          const patientRecords = records.filter(record => record.patientId === patient.id);
          const latest = patientRecords.at(-1);
          const active = selectedPatient?.id === patient.id;
          const patientAlerts = alerts.filter(item => item.patientId === patient.id);
          const alert = patientAlerts.find(item => item.status !== "RESOLVED");
          const target = patient.targetFlexion ?? 110;
          const pct = latest ? Math.max(4, Math.min(100, Math.round((latest.flexionAngle / Math.max(1, target)) * 100))) : 0;

          return (
            <div key={patient.id} className={cn("px-4 py-3 transition-colors", active && "bg-sage-50/70 md:ring-1 md:ring-inset md:ring-ink-600", !active && (alert?.severity === "HIGH" || alert?.severity === "CRITICAL") && "md:ring-2 md:ring-inset md:ring-red-500/70")}>
              <button type="button" aria-pressed={active} className="w-full text-left" onClick={() => onSelect(patient.id)}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[1rem] font-semibold text-[#1C1C1E]">{patient.name}</span>
                    <span className="ml-2 text-xs text-[#8E8E93]">{patient.roomNumber ?? "居家"} · 术后{daysAfterSurgery(patient.surgeryDate)}天</span>
                  </div>
                  <Badge variant={riskVariant(patient.riskLevel)} className="shrink-0">{riskLabels[patient.riskLevel]}</Badge>
                </div>
                <div className="mt-2.5 flex items-center gap-3 md:hidden">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E5E5EA]">
                    <div className={cn("h-full rounded-full transition-all", (latest?.flexionAngle ?? 100) < 78 ? "bg-[#FF9500]" : "bg-[#0F766E]")} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="tabular shrink-0 text-xs font-semibold text-[#1C1C1E]">
                    {latest ? `${latest.flexionAngle.toFixed(0)}°` : "--"} / {target}°
                  </span>
                </div>
                {alert ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#FF3B30]">
                    <span className="size-1.5 shrink-0 rounded-full bg-[#FF3B30]" />
                    <span className="max-md:truncate">{alert.title}</span>
                  </p>
                ) : null}
                <div className="hidden md:grid grid-cols-3 gap-1.5 text-center text-[11px] md:mt-4 md:gap-2 md:text-xs">
                  <span className={cn("rounded-xl px-2 py-1.5 md:rounded-2xl md:py-2", active ? "bg-white/85 text-ink-800" : "bg-[#e2ede6] text-[#3c6552]")}>屈曲 {latest ? `${latest.flexionAngle.toFixed(0)}°` : "--"}</span>
                  <span className={cn("rounded-xl px-2 py-1.5 md:rounded-2xl md:py-2", active ? "bg-white/85 text-ink-800" : "bg-[#e2ede6] text-[#3c6552]")}>频次 {latest?.activityFrequency ?? "--"}</span>
                  <span className={cn("rounded-xl px-2 py-1.5 md:rounded-2xl md:py-2", active ? "bg-white/85 text-ink-800" : "bg-[#fbf1dd] text-[#6f4c1c]")}>疼痛 {latest?.source === "MANUAL" && latest.painScore != null ? latest.painScore : "未填"}</span>
                </div>
              </button>
              <div className={active ? "" : "hidden md:block"}>
                <PatientDetailDialog
                  patient={patient}
                  records={patientRecords}
                  alerts={patientAlerts}
                  nursingRecords={nursingRecords.filter(record => record.patientId === patient.id)}
                  aiAnalyses={aiAnalyses.filter(analysis => analysis.patientId === patient.id)}
                />
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </section>
  );
}
