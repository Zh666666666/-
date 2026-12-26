import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/fraunces/wght-italic.css";

import { RoleNavigation } from "@/components/role-navigation";
import { shortName, siteName, siteOrigin, themeColor } from "@/lib/site-metadata";
import "./globals.css";

const description = "面向家属、护士与康复团队的智能护膝实时监测平台";

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: { default: siteName, template: `%s | ${shortName}` },
  description,
  openGraph: {
    type: "website", locale: "zh_CN", siteName, title: siteName, description,
    images: [{ url: "/tka-512.png", width: 512, height: 512, alt: shortName }],
  },
  appleWebApp: { capable: true, title: shortName, statusBarStyle: "default" },
  icons: { apple: "/tka-192.png" },
};

export const viewport: Viewport = {
  themeColor,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html:
          'try{if(localStorage.getItem("tka-text-scale")==="large")document.documentElement.dataset.textScale="large"}catch{}',
        }} />
      </head>
      <body>
        {children}
        <RoleNavigation />
      </body>
    </html>
  );
}
