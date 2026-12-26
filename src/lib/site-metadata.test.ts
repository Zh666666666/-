import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import manifest from "../app/manifest";
import robots from "../app/robots";
import sitemap from "../app/sitemap";

test("robots excludes every private section for all crawlers", () => {
  assert.deepEqual(robots().rules, {
    userAgent: "*",
    allow: ["/", "/help", "/legal/"],
    disallow: [
      "/api/", "/family", "/nurse", "/browse", "/appointments", "/sensor-live", "/evidence",
      "/hardware-demo", "/login", "/register", "/forgot-password",
    ],
  });
});

test("sitemap lists only public pages on the advertised origin", () => {
  const index = new URL(String(robots().sitemap));
  assert.match(index.protocol, /^https?:$/);
  assert.equal(index.pathname, "/sitemap.xml");
  assert.deepEqual(sitemap().map(entry => entry.url), [
    "/", "/help", "/legal/terms", "/legal/privacy", "/legal/disclaimer",
  ].map(path => index.origin + path));
});

test("standalone manifest starts at home and ships matching PNG icons", () => {
  const app = manifest();
  assert.ok(app.name && app.short_name);
  assert.equal(app.start_url, "/");
  assert.equal(app.scope, "/");
  assert.equal(app.display, "standalone");
  assert.equal(app.theme_color, "#0F766E");
  assert.equal(app.background_color, "#F5F7FA");
  for (const size of [192, 512]) {
    const icon = app.icons?.find(item => item.sizes === `${size}x${size}`);
    assert.ok(icon && icon.type === "image/png");
    const png = readFileSync(`public${icon.src}`);
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});
