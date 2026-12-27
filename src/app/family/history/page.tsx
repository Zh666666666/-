import { getDataAccessContext } from "@/lib/server-access";
import { getDemoProfile } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { TrainingHistory } from "@/components/training-history";

export default async function FamilyHistoryPage() {
  const access = await getDataAccessContext({ requireDemoLogin: true });
  const id = isDemoMode() ? getDemoProfile("family")?.patientId : access?.patientId;
  return <TrainingHistory role="family" summaryId={access?.role === "family" ? id : null} />;
}
