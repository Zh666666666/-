import type { RehabMetrics } from "@/lib/rehab-metrics";
import type { DevicePlacement, KneeDataPoint, SensorSampleItem } from "@/lib/rehab";

export type LiveSnapshot = {
  session?: { id: string; status: string } | null;
  patientId: string;
  updatedAt: string;
  sampleCount: number;
  dualActive: boolean;
  mode: string;
  latest: SensorSampleItem | null;
  latestByPlacement: Partial<Record<DevicePlacement, SensorSampleItem | null>>;
  samples: SensorSampleItem[];
  clinicalRecords: Pick<KneeDataPoint, "recordedAt" | "flexionAngle" | "source">[];
  metrics: RehabMetrics;
};
