import Link from "next/link";
import { FileText } from "lucide-react";
import { PatientMedicalRecord } from "@/components/patient-medical-record";
import { GatewayCredentials } from "@/components/gateway-credentials";

export default async function NursePatientRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="pb-28 md:pb-6">
      <div className="mx-auto flex max-w-4xl items-center justify-end px-4 pt-3 md:px-6">
        <Link
          className="inline-flex items-center gap-1.5 rounded-full border border-[#0066CC]/25 bg-white px-4 py-2 text-sm font-semibold text-[#0066CC] shadow-sm transition hover:bg-blue-50"
          href={`/nurse/patients/${encodeURIComponent(id)}/summary`}
        >
          <FileText className="size-4" />
          门诊复诊摘要单
        </Link>
      </div>
      <PatientMedicalRecord role="nurse" patientId={id} backHref="/nurse" standalone />
      <GatewayCredentials key={id} patientId={id} />
    </main>
  );
}
