import type { MetadataRoute } from "next";
import { shortName, siteName, themeColor } from "../lib/site-metadata";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: siteName,
    short_name: shortName,
    lang: "zh-CN",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: themeColor,
    background_color: "#F5F7FA",
    icons: [192, 512].map(size => ({
      src: `/tka-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
