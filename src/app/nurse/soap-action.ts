"use server";

import { loadSoapData } from "@/lib/soap-data";

export async function fetchSoapDraft(id: string) {
  if (typeof id !== "string" || !id || id.length > 128) return null;
  return (await loadSoapData(id))?.draft ?? null;
}
