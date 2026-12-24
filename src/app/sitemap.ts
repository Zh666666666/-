import type { MetadataRoute } from "next";
import { siteOrigin } from "../lib/site-metadata";

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return ["/", "/help", "/legal/terms", "/legal/privacy", "/legal/disclaimer"]
    .map(path => ({ url: origin + path }));
}
