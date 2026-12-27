import { ClipboardList } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";
import { fetchSoapDraft } from "@/app/nurse/soap-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { catalog, type RehabPrescription } from "@/lib/rehab-coach";
import type { PatientSummary } from "@/lib/rehab";
import type { SoapDraft } from "./nurse-templates";

type Props = { patient: PatientSummary; setDraft: Dispatch<SetStateAction<SoapDraft>> };

export function ClinicalFill({ patient, setDraft, loading, setLoading }: Props & {
  loading: boolean; setLoading: (value: boolean) => void;
}) {
  const [notice, setNotice] = useState("");
  async function fill() {
    setLoading(true);
    setNotice("");
    try {
      const data = await fetchSoapDraft(patient.id);
      if (!data) throw new Error();
      setDraft(current => {
        const next = { ...current };
        for (const key of ["subjective", "objective", "assessment", "plan", "diagnosis"] as const) {
          if (!current[key].trim()) next[key] = data[key];
        }
        return next;
      });
      setNotice("仅填入空白项，原有内容已保留。请复核建议诊断和计划，填写家属指导后保存。");
    } catch {
      setNotice("临床数据读取失败，原稿已保留。请检查网络和患者权限后重试。");
    } finally {
      setLoading(false);
    }
  }
  return <div>
    <Button className="h-auto w-full whitespace-normal bg-teal-700 py-3" disabled={loading} onClick={fill}>
      <ClipboardList />{loading ? "正在读取…" : "一键带入最新临床数据（S/O）"}
    </Button>
    <p role="status" className="mt-1 text-sm text-slate-700">{notice || "同时补齐空白的 A、P 和建议诊断，保留手写内容。"}</p>
  </div>;
}

export function PrescriptionPanel({ patient, setDraft, rx }: Props & { rx?: RehabPrescription }) {
  function change(prescription?: RehabPrescription) {
    setDraft(current => ({ ...current, prescription }));
  }
  return <section className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm">
    <label className="flex items-center gap-2 font-semibold text-teal-900">
      <input type="checkbox" checked={!!rx} onChange={event => change(event.target.checked
        ? { customTargetFlexion: patient.targetFlexion, stopPainThreshold: 7 } : undefined)} />
      保存时同步下发患者跟练处方（立即生效于患者端跟练教练）
    </label>
    {rx && <div className="mt-3 grid gap-3">
      <p>新处方将替换上一份。请核对目标与停止条件，未选动作时按阶段自动安排。</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <label>目标屈曲角（31–150°）
          <Input type="number" min={31} max={150} value={rx.customTargetFlexion || ""}
            onChange={e => change({ ...rx, customTargetFlexion: +e.target.value })} />
        </label>
        <label>阶段覆盖
          <select className="block h-11 w-full rounded-xl bg-white px-2" value={rx.stageOverride ?? ""}
            onChange={e => change({ ...rx, stageOverride: (e.target.value || undefined) as RehabPrescription["stageOverride"] })}>
            <option value="">按术后天数</option><option value="EARLY">早期</option>
            <option value="INTERMEDIATE">中期</option><option value="ADVANCED">进阶期</option>
          </select>
        </label>
        <label>疼痛停止阈值（1–7 分）
          <Input type="number" min={1} max={7} value={rx.stopPainThreshold || ""}
            onChange={e => change({ ...rx, stopPainThreshold: +e.target.value })} />
        </label>
      </div>
      <strong>每日处方动作</strong>
      <div className="grid gap-2 sm:grid-cols-3">{catalog.map(({ id, title }) =>
        <label key={id} className="flex items-center gap-2">
          <input type="checkbox" checked={rx.dailyExercises?.some(item => item.id === id) ?? false}
            onChange={event => {
              const items = rx.dailyExercises ?? [];
              const dailyExercises = event.target.checked ? [...items, { id }] : items.filter(item => item.id !== id);
              change({ ...rx, dailyExercises: dailyExercises.length ? dailyExercises : undefined });
            }} />{title}
        </label>)}</div>
    </div>}
  </section>;
}
