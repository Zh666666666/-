import type { DevicePlacement } from "@/lib/rehab";
import type { RehabMetrics } from "@/lib/rehab-metrics";

export const placementLabels: Record<DevicePlacement, string> = {
  THIGH: "大腿",
  SHANK: "小腿",
  BRACE: "护具",
  UNKNOWN: "未指定",
};

export const sourceLabels: Record<string, string> = {
  HARDWARE: "真实硬件",
  DEMO: "演示",
  SMART_BRACE: "智能护具",
  MANUAL: "人工",
};

const qualityReasonLabels: Record<string, string> = {
  ACCEL_ALL_ZERO: "加速度三轴均为零，请检查设备并重新归零",
  GYRO_ZERO_POSE_MOTION: "姿态持续旋转但陀螺仪三轴接近零，请检查传感器并重新归零",
  POSE_GYRO_DIVERGENCE: "姿态转角持续明显大于陀螺仪积分转角，请检查传感器并复测",
  GYRO_NEAR_SATURATION: "陀螺仪单轴角速度接近量程上限，请检查固定情况并复测",
  NOT_HARDWARE: "当前不是来自真实传感器的数据",
  CALIBRATION_MISSING: "尚未完成双传感器归零",
  ANGLE_VERSION_CHANGED: "测量算法版本不一致，请使用同一版本重新开始训练",
  ZERO_CHANGED: "本次记录中的归零设置发生变化，请归零后重新开始训练",
  BASELINE_CHANGED: "设备读数与本次归零记录不匹配，请核对设备后重新训练",
  POSE_DISAGREEMENT: "两只设备的相对转动与估算膝角不一致，已暂停统计",
  RETURN_SHIFT: "连续三次回位角度向同一方向变化，累计超过 6°，请核对动作与佩戴",
  POSE_ZERO_REQUIRED: "缺少设备起始位置，请先给两只设备归零",
  POSE_INCOMPLETE: "缺少完整的三轴姿态读数，请检查两只设备的连接",
  CALIBRATION_MISMATCHED: "归零记录与当前大腿/小腿分配不一致，请重新归零",
  CALIBRATION_NOT_GOOD: "本次归零未通过，请重新佩戴并归零",
  TOO_FEW_SYNCHRONIZED_PAIRS: "两只传感器同时采集的数据还不够",
  OBSERVATION_TOO_SHORT: "训练时间太短，请继续完成至少一次完整屈伸",
  PAIR_SYNC_FAILED: "两只传感器的时间没有对齐，请检查连接后重新训练",
  CALLBACK_DRIFT: "两路蓝牙回调节奏持续偏离，已暂停统计。请重新连接并开始新记录",
  IRREGULAR_SAMPLING: "采集出现明显中断，请保持手机与传感器连接",
  IMPLAUSIBLE_MOTION: "动作变化超出可信范围，请检查传感器是否松动",
  NO_COMPLETE_MOVEMENT_CYCLE: "尚未识别到一次完整屈伸",
  QUALITY_SCORE_LOW: "当前数据质量总分不足",
};

export function qualityReasonLabel(code: string) {
  return qualityReasonLabels[code] ?? `技术复核项：${code}`;
}

export function formatClock(value: string | null | undefined) {
  if (!value) return "--:--:--";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export function formatNumber(value: number | null | undefined, digits = 1) {
  if (typeof value !== "number" || Number.isNaN(value)) return "--";
  return value.toFixed(digits);
}

export function formatLatency(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return value < 1_000 ? `${Math.round(value)} ms` : `${(value / 1_000).toFixed(2)} s`;
}

export function riskLabel(level: RehabMetrics["risk"]["level"]) {
  if (level === "HIGH") return "高风险复核";
  if (level === "WATCH") return "需要关注";
  if (level === "STABLE") return "当前稳定";
  return "数据不足";
}

export function riskVariant(level: RehabMetrics["risk"]["level"]): "destructive" | "warning" | "success" | "outline" {
  if (level === "HIGH") return "destructive";
  if (level === "WATCH") return "warning";
  if (level === "STABLE") return "success";
  return "outline";
}
