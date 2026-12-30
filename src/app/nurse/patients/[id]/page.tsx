import { PatientMedicalRecord } from "@/components/patient-medical-record";
import { GatewayCredentials } from "@/components/gateway-credentials";

export default async function NursePatientRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="min-h-screen bg-[#F2F2F7] pb-28 md:bg-canvas md:pb-6">
      <PatientMedicalRecord
        role="nurse"
        patientId={id}
        backHref="/nurse"
        summaryHref={`/nurse/patients/${encodeURIComponent(id)}/summary`}
        standalone
      />
      <div className="px-4 md:px-10">
        <GatewayCredentials key={id} patientId={id} />
      </div>
    </main>
  );
}
