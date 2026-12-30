import { cookies } from "next/headers";

import { authRoleCookie, resolveAuthRole, type UserRole } from "./auth";
import { resolveAuthMode } from "./env";
import { localSessionCookie, verifyLocalSession } from "./local-auth";
import { createSupabaseServerClient } from "./supabase-server";

export async function getServerViewerRole(): Promise<UserRole | null> {
  try {
    const cookieStore = await cookies();
    const cookieRole = cookieStore.get(authRoleCookie)?.value;
    const authMode = resolveAuthMode();

    if (authMode === "local") {
      const session = await verifyLocalSession(
        cookieStore.get(localSessionCookie)?.value,
        process.env["LOCAL_AUTH_SESSION_SECRET"],
      );
      return session?.role ?? null;
    }

    if (authMode === "supabase") {
      // Fast path: middleware already validated the Supabase user on protected routes;
      // if role cookie matches "family" | "nurse", use it immediately or fall back to getUser().
      if (cookieRole === "family" || cookieRole === "nurse") {
        return cookieRole;
      }
      const supabase = await createSupabaseServerClient();
      const { data } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
      return resolveAuthRole(data.user, null);
    }

    return resolveAuthRole(null, cookieRole);
  } catch {
    return null;
  }
}
