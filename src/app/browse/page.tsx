import { getServerViewerRole } from "@/lib/server-viewer-role";

import { BrowseClient } from "./browse-client";

export default async function BrowsePage() {
  const initialRole = await getServerViewerRole();
  return <BrowseClient initialRole={initialRole} />;
}
