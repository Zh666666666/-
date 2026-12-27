import Link from "next/link";
import { PatientMedicalRecord } from "@/components/patient-medical-record";
import { GatewayCredentials } from "@/components/gateway-credentials";

export default async function NursePatientRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="pb-28 md:pb-0"><Link className="inline-block p-4 font-semibold text-blue-700" href={`/nurse/patients/${encodeURIComponent(id)}/summary`}>门诊复诊摘要单</Link><PatientMedicalRecord role="nurse" patientId={id} backHref="/nurse" standalone /><GatewayCredentials key={id} patientId={id} /></main>;
}
