export const siteName = "TKA 术后膝关节康复监测管理平台";
export const shortName = "TKA 康复";
export const themeColor = "#0F766E";

export function siteOrigin() {
  const url = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");
  return new URL(url).origin;
}
