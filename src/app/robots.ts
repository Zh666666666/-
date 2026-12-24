import type { MetadataRoute } from "next";
import { siteOrigin } from "../lib/site-metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/help", "/legal/"],
      disallow: [
        "/api/", "/family", "/nurse", "/browse", "/appointments", "/sensor-live", "/evidence",
        "/hardware-demo", "/login", "/register", "/forgot-password",
      ],
    },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
