import { toDatetimeLocal } from "@/lib/appointment-time";
import { type NursingSoapFields, type PatientSummary } from "@/lib/rehab";

export type GuidanceTemplateKey = "pain" | "lowActivity" | "familyAnxiety" | "homeSafety";
export type SoapTemplateKey = "postOpPain" | "fallRisk" | "familyStress";

export type GuidanceState = {
  guidance: string;
  notes: string;
  saving: boolean;
};

export type SoapDraft = NursingSoapFields & {
  prescription?: import("@/lib/rehab-coach").RehabPrescription;
  diagnosis: string;
  guidance: string;
  notes: string;
  actionType: string;
  nextFollowUp: string;
};

export function defaultExpectedTime() {
  return toDatetimeLocal(new Date(Date.now() + 24 * 60 * 60_000));
}

export const commonNursingDiagnoses = [
  "术后疼痛",
  "关节活动受限",
  "肿胀风险",
  "跌倒风险",
  "康复焦虑",
  "睡眠受疼痛影响",
  "家庭照护压力",
  "自我照护不足",
  "家属照护配合需加强",
] as const;

export const nursingCarePrinciples = [
  {
    title: "先稳住情绪",
    description: "预警出现后先确认疼痛、肿胀和紧张程度，再安排训练强度。",
  },
  {
    title: "指导写清停止条件",
    description: "家属需要知道何时暂停训练、何时冷敷抬高、何时联系护士。",
  },
  {
    title: "交接有据可查",
    description: "每次指导、电话随访、上门评估都保留记录，方便下一班继续处理。",
  },
];

export const hospitalQualityModel = [
  {
    title: "1. 数据采集",
    description: "查看活动度、训练频次、训练时长和疼痛趋势，减少手工抄录。",
  },
  {
    title: "2. 风险优先级",
    description: "低角度、低频次、高疼痛患者优先进入随访和处置队列。",
  },
  {
    title: "3. 护理处置",
    description: "远程指导、康复调整、上门评估和 SOAP 记录统一留痕。",
  },
  {
    title: "4. 家属反馈",
    description: "处理结果同步到家属端，便于患者在家按同一计划执行。",
  },
];

export const nurseQualityActions = [
  "晨间巡屏：先看高危预警和疼痛升高患者，确定当天优先随访对象。",
  "床旁或远程指导：填写今日训练目标、暂停条件和家属观察重点。",
  "交接班复盘：查看已处理、待随访、需上门的患者和护理记录。",
  "护理质量追踪：关注活动度、训练依从性、预警关闭率和家属反馈。",
];

export const guidanceTemplateOptions: Array<{ key: GuidanceTemplateKey; label: string; helper: string }> = [
  { key: "pain", label: "疼痛升高", helper: "先停强训练，复核疼痛和肿胀" },
  { key: "lowActivity", label: "活动不足", helper: "拆成短时多组，提高依从性" },
  { key: "familyAnxiety", label: "家属焦虑", helper: "先安抚，再解释数据含义" },
  { key: "homeSafety", label: "居家安全", helper: "防跌倒与夜间起身提醒" },
];

export const soapTemplateOptions: Array<{ key: SoapTemplateKey; label: string; helper: string }> = [
  { key: "postOpPain", label: "术后疼痛 SOAP", helper: "疼痛、活动度、训练计划" },
  { key: "fallRisk", label: "跌倒风险 SOAP", helper: "步态、环境、扶行教育" },
  { key: "familyStress", label: "家属压力 SOAP", helper: "照护焦虑与沟通支持" },
];

export function guidanceTemplateFor(key: GuidanceTemplateKey, patient: PatientSummary | null): Pick<GuidanceState, "guidance" | "notes"> {
  const name = patient?.name ?? "家人";

  if (key === "pain") {
    return {
      guidance: `${name}今天先暂停高强度屈膝训练，完成 1 组低强度踝泵和坐位轻柔屈伸即可。家属先确认疼痛位置、肿胀变化和护具佩戴，疼痛超过 6 分或持续加重时停止训练并联系护士。`,
      notes: "处置重点：先安抚，复核疼痛、肿胀、护具位置，再给出停止条件。",
    };
  }

  if (key === "lowActivity") {
    return {
      guidance: `${name}今天不追求一次练很多，改为每 2-3 小时 1 组，每组 5-8 分钟。家属负责提醒、陪数节奏和记录完成情况，出现明显疲劳或肿胀时减少一组。`,
      notes: "处置重点：缩短单次训练时间，增加少量多次陪练，记录完成情况。"
    };
  }

  if (key === "familyAnxiety") {
    return {
      guidance: `${name}的这条数据需要护士复核，但不代表恢复一定变差。家属今天先按原计划少量训练，重点观察疼痛、肿胀、睡眠和情绪变化；有担心可以继续记录给护士判断。`,
      notes: "处置重点：说明预警含义，交代观察重点，避免盲目加练或过度紧张。"
    };
  }

  return {
    guidance: `${name}夜间起身先开灯、坐稳 30 秒再站立，家属在患侧旁边保护；地面保持干燥，常用物品放在伸手可及处，今天避免急转、快走和无人陪伴上下楼。`,
    notes: "处置重点：防跌倒、夜间起身、动线整理和家属扶行位置。"
  };
}

export function soapTemplateFor(key: SoapTemplateKey, patient: PatientSummary | null): SoapDraft {
  const name = patient?.name ?? "家人";

  if (key === "fallRisk") {
    return {
      actionType: "REHAB_ADJUSTMENT",
      diagnosis: "跌倒风险",
      guidance: `${name}今日重点预防跌倒：夜间起身先坐稳再站立，家属在旁保护，避免急转和无人陪伴上下楼。`,
      notes: "",
      subjective: "",
      objective: "",
      assessment: "",
      plan: "计划开展防跌倒宣教，调整常用物品摆放，夜间预留照明，家属陪同起身和上下楼。",
      nextFollowUp: defaultExpectedTime(),
    };
  }

  if (key === "familyStress") {
    return {
      actionType: "PHONE_CALL",
      diagnosis: "家庭照护压力",
      guidance: `${name}的家属今天先不用追求训练量，重点记录疼痛、肿胀和最担心的问题。护士会根据记录一起调整计划。`,
      notes: "",
      subjective: "",
      objective: "",
      assessment: "",
      plan: "电话随访家属，明确今日训练目标、停止条件、异常上报方式和下一次复盘时间。",
      nextFollowUp: defaultExpectedTime(),
    };
  }

  return {
    actionType: "REMOTE_GUIDANCE",
    diagnosis: "术后疼痛",
    guidance: `${name}今日以低强度屈伸和踝泵为主，疼痛超过 6 分、肿胀明显或动作质量下降时暂停，家属记录变化后同步护士。`,
    notes: "",
    subjective: "",
    objective: "",
    assessment: "",
    plan: "维持短时多组训练，训练前后评估疼痛和肿胀；家属陪练时先问感受再协助动作。",
    nextFollowUp: defaultExpectedTime(),
  };
}

export function composeSoapAssessment(diagnosis: string, assessment: string) {
  return diagnosis ? `护理诊断：${diagnosis}\n${assessment}` : assessment;
}

export function actionTypeLabel(actionType: string) {
  const labels: Record<string, string> = {
    REMOTE_GUIDANCE: "远程指导",
    PHONE_CALL: "电话随访",
    HOME_VISIT: "上门护理",
    REHAB_ADJUSTMENT: "康复调整",
    MEDICATION_REMINDER: "用药提醒",
  };

  return labels[actionType] ?? actionType;
}

export function emptySoapDraft(): SoapDraft {
  return {
    actionType: "REMOTE_GUIDANCE",
    diagnosis: "",
    guidance: "",
    notes: "",
    subjective: "",
    objective: "",
    assessment: "",
    plan: "",
    nextFollowUp: "",
  };
}
