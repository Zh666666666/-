import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Prisma } from "@prisma/client";

import { createRateLimiter, createSharedRateLimiter } from "./rate-limit";

test("allows up to max requests within a window", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 3 });
  assert.equal(limiter.check("a", 0).allowed, true);
  assert.equal(limiter.check("a", 100).allowed, true);
  assert.equal(limiter.check("a", 200).allowed, true);
  const blocked = limiter.check("a", 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.resetAt, 1000);
});

test("resets after the window elapses", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
  assert.equal(limiter.check("a", 0).allowed, true);
  assert.equal(limiter.check("a", 500).allowed, false);
  assert.equal(limiter.check("a", 1000).allowed, true);
});

test("keys are isolated", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
  assert.equal(limiter.check("a", 0).allowed, true);
  assert.equal(limiter.check("b", 0).allowed, true);
  assert.equal(limiter.check("a", 0).allowed, false);
});

test("reset clears a key", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
  assert.equal(limiter.check("a", 0).allowed, true);
  limiter.reset("a");
  assert.equal(limiter.check("a", 0).allowed, true);
});

test("prunes expired entries so the map does not grow unbounded", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 5 });
  for (let i = 0; i < 100; i += 1) {
    limiter.check(`client-${i}`, 0);
  }
  assert.equal(limiter.size(), 100);
  // A later request past every window should prune the stale entries.
  limiter.check("late", 2000);
  assert.equal(limiter.size(), 1);
});

test("enforces a hard cap on total entries", () => {
  const limiter = createRateLimiter({ windowMs: 100_000, max: 5, maxEntries: 10 });
  for (let i = 0; i < 50; i += 1) {
    limiter.check(`client-${i}`, i); // staggered so all windows are still open
  }
  assert.ok(limiter.size() <= 10, `expected <= 10 entries, got ${limiter.size()}`);
});

test("shared PostgreSQL rate limits", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(await readFile("prisma/migrations/20261224010000_shared_rate_limit_buckets/migration.sql", "utf8"));
  const store = {
    async query(sql: Prisma.Sql) {
      return (await db.query<{ count: number; resetAt: Date }>(sql.text, sql.values)).rows;
    },
    execute: (sql: Prisma.Sql) => db.query(sql.text, sql.values),
  };
  const options = { scope: "login", windowMs: 60_000, max: 2, store };
  const a = createSharedRateLimiter(options);
  const b = createSharedRateLimiter(options);

  await t.test("instances share the same window and reset only the selected scope and key", async () => {
    const first = await a.check("alice");
    assert.equal(first.remaining, 1);
    assert.deepEqual(await b.check("alice"), { ...first, allowed: true, remaining: 0 });
    assert.deepEqual(await a.check("alice"), { ...first, allowed: false, remaining: 0 });
    const other = createSharedRateLimiter({ ...options, scope: "reset" });
    assert.equal((await other.check("alice")).remaining, 1);
    await b.check("bob");
    await b.reset("alice");
    assert.equal((await a.check("alice")).remaining, 1);
    assert.equal((await other.check("alice")).remaining, 0);
    assert.equal((await a.check("bob")).remaining, 0);
  });

  await t.test("concurrent calls across instances admit exactly max requests", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).check("race")));
    assert.equal(results.filter((result) => result.allowed).length, options.max);
    assert.equal(new Set(results.map((result) => result.resetAt)).size, 1);
  });

  await t.test("upsert renews an expired window and cleanup removes stale rows", async () => {
    await db.exec("UPDATE rate_limit_buckets SET reset_at = TIMESTAMP '2000-01-01'");
    const renewed = await a.check("race");
    assert.equal(renewed.remaining, 1);
    assert.ok(renewed.resetAt > Date.now());
    const fresh = createSharedRateLimiter(options);
    assert.equal((await fresh.check("race")).remaining, 0);
    const { rows } = await db.query("SELECT count FROM rate_limit_buckets");
    assert.deepEqual(rows, [{ count: 2 }]);
  });
});
