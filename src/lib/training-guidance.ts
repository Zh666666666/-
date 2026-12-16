import type { RehabMetrics } from "./rehab-metrics";

export function familyStatus(metrics: RehabMetrics | null, aborted = false) {
  if (!metrics) return "INSUFFICIENT_DATA";
  if (metrics.warnings.some(w => w.requiresHumanConfirmation && w.severity !== "INFO")) return "NEEDS_ATTENTION";
  if (aborted || !metrics.clinicalEligible || metrics.risk.score === null) return "INSUFFICIENT_DATA";
  return metrics.risk.level === "STABLE" ? "NORMAL" : "NEEDS_ATTENTION";
}

export function liveGuidance(metrics: RehabMetrics | null, synced: boolean, hasSample: boolean) {
  const warnings = metrics?.warnings.filter(w => w.requiresHumanConfirmation && w.severity !== "INFO") ?? [];
  const impact = warnings.some(w => w.code === "POSSIBLE_FALL_IMPACT");
  const high = warnings.some(w => w.severity === "HIGH");
  const review = warnings.length || (synced && metrics && familyStatus(metrics) === "NEEDS_ATTENTION");
  if (review) {
    const reasons = warnings.map(w => {
      if (w.code === "PAIN_HIGH") return "最近填写的疼痛评分较高";
      if (w.code === "ROM_REGRESSION") return "最近记录的弯曲幅度比之前小";
      return "设备记录到较强晃动，不能据此判断是否跌倒";
    });
    return {
      tone: high || metrics?.risk.level === "HIGH" ? "urgent" : "review",
      title: impact ? "请先确认家人是否安全" : "这次记录需要核对",
      detail: (synced ? "" : "当前未同步，以下是已有记录。") +
        (reasons.length ? reasons.join("；") + "。" : "训练记录触发了复核提醒，原因可在专业详情中查看。"),
      action: impact ? "请确认有无跌倒或不适，并将情况反馈给护士。" : "请把本次记录和家人的实际感受一起反馈给护士。",
    };
  }
  if (synced && metrics?.dataQuality.reasonCodes.includes("CALLBACK_DRIFT")) return {
    tone: "waiting",
    title: "两只设备的记录逐渐错开了",
    detail: "手机收到数据的节奏不一致，本次暂不评分。这不代表训练出了问题。",
    action: "请结束本次记录，重新连接两只设备后再开始。",
  };
  if (synced && metrics?.dataQuality.measurementStatus === "SETUP_REQUIRED") {
    if (metrics.dataQuality.reasonCodes.includes("RETURN_SHIFT")) return {
      tone: "waiting",
      title: "几次动作回到的位置不同",
      detail: "可能是每次动作幅度不同，也可能是设备位置变了。暂时不评分。",
      action: "请核对绑带和起始姿势，不必刻意伸直。若调整了设备，请重新归零并开始新记录。",
    };
    const mismatch = metrics.dataQuality.reasonCodes.includes("POSE_DISAGREEMENT");
    return {
      tone: "waiting",
      title: mismatch ? "这次角度读数对不上" : "请先核对两只设备",
      detail: mismatch ? "设备记录的转动和估算角度不一致。这不代表身体出现异常。" : "本次设备设置或读数不完整，暂时无法评价训练。",
      action: "请检查大腿和小腿设备的位置及绑带，结束本次记录，重新归零后再开始。",
    };
  }
  if (!synced || !metrics || familyStatus(metrics) !== "NORMAL") {
    return {
      tone: "waiting",
      title: !synced && hasSample ? "实时数据未同步" : "暂时无法判断",
      detail: hasSample ? "现有读数不足以判断当前情况，不代表身体出现异常。" : "还没有收到本次训练数据。",
      action: !synced ? "请检查两只设备的连接和手机网络。" :
        metrics?.dataQuality.measurementStatus === "TECHNICAL_ISSUE" ? "请检查设备佩戴和连接情况。" :
          "请等待系统记录一次完整的弯曲和伸直。",
    };
  }
  return { tone: "stable", title: "当前记录没有触发复核提醒",
    detail: "这只反映已收到的数据，不能代替家人的实际感受。", action: "如有不适，请及时告诉护士。" };
}
