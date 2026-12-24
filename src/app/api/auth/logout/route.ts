import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { authRoleCookie } from "@/lib/auth";
import { localSessionCookie } from "@/lib/local-auth";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  const result = await supabase?.auth.signOut();
  if (result?.error) {
    return NextResponse.json({ error: "退出登录失败，请稍后重试。" }, { status: 502 });
  }

  const cookieStore = await cookies();
  cookieStore.delete(authRoleCookie);
  cookieStore.delete(localSessionCookie);

  return NextResponse.json({ ok: true });
}
