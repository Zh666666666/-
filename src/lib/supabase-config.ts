import { hasSupabaseAuthConfiguration, resolveAppMode, resolveAuthMode } from "@/lib/env";

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export function resolveSupabaseClientEnabled(env?: Parameters<typeof resolveAuthMode>[0]) {
  if (!hasSupabaseAuthConfiguration(env)) return false;
  const authMode = resolveAuthMode(env);
  if (authMode === "supabase") return true;
  if (authMode === "demo" || authMode === "local") return false;
  // Browser bundles only receive NEXT_PUBLIC_* variables; when production public Supabase keys
  // are present and neither AUTH_MODE nor NEXT_PUBLIC_AUTH_MODE selected local auth, enable client.
  const serverAuth = env ? env.AUTH_MODE : process.env.AUTH_MODE;
  const publicAuth = env ? env.NEXT_PUBLIC_AUTH_MODE : process.env.NEXT_PUBLIC_AUTH_MODE;
  return !serverAuth && !publicAuth && resolveAppMode(env) === "production";
}

export const isSupabaseConfigured = resolveSupabaseClientEnabled();
