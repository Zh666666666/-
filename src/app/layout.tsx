import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/fraunces/wght-italic.css";

import { RoleNavigation } from "@/components/role-navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: "TKA 术后膝关节康复监测管理平台",
  description: "面向家属、护士与康复团队的智能护膝实时监测平台",
};

export const viewport: Viewport = {
  themeColor: "#0b1512",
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
    <html lang="zh-CN">
      <body>
        {children}
        <RoleNavigation />
      </body>
    </html>
  );
}
