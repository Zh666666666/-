import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";

import { isDemoMode } from "./env";
import { prisma } from "./prisma";

/**
 * 内存滑动窗口限流器。
 *
 * 之前各认证路由各自维护一个模块级 Map，只在成功时删除条目，
 * 失败尝试和过期窗口会一直累积——攻击者轮换 IP/邮箱即可无上限
 * 撑大内存。这里统一实现：每次读写顺带修剪过期条目，并对条目
 * 总数设硬上限，超限时先淘汰最旧的窗口，避免无界增长。
 *
 * 纯内存实现仅用于单实例。公开认证接口使用下方的共享限流器。
 */

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
};

type Bucket = { count: number; resetAt: number };

export type RateLimiter = {
  check: (key: string, nowMs?: number) => RateLimitResult;
  reset: (key: string) => void;
  size: () => number;
};

export type RateLimiterOptions = {
  /** 窗口长度（毫秒）。 */
  windowMs: number;
  /** 单个窗口内允许的最大请求数。 */
  max: number;
  /** 条目总数硬上限，防止键空间被攻击者撑爆。默认 10000。 */
  maxEntries?: number;
};

export function createRateLimiter({ windowMs, max, maxEntries = 10_000 }: RateLimiterOptions): RateLimiter {
  const buckets = new Map<string, Bucket>();

  function prune(nowMs: number) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= nowMs) buckets.delete(key);
    }
  }

  function evictOldestIfFull() {
    if (buckets.size < maxEntries) return;
    // Map 保持插入顺序；最旧的窗口最先到期，优先淘汰。
    let oldestKey: string | null = null;
    let oldestResetAt = Infinity;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt < oldestResetAt) {
        oldestResetAt = bucket.resetAt;
        oldestKey = key;
      }
    }
    if (oldestKey !== null) buckets.delete(oldestKey);
  }

  return {
    check(key, nowMs = Date.now()) {
      prune(nowMs);

      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= nowMs) {
        evictOldestIfFull();
        const resetAt = nowMs + windowMs;
        buckets.set(key, { count: 1, resetAt });
        return { allowed: true, remaining: max - 1, resetAt };
      }

      if (existing.count >= max) {
        return { allowed: false, remaining: 0, resetAt: existing.resetAt };
      }

      existing.count += 1;
      return { allowed: true, remaining: max - existing.count, resetAt: existing.resetAt };
    },

    reset(key) {
      buckets.delete(key);
    },

    size() {
      return buckets.size;
    },
  };
}

type DatabaseBucket = { count: number; resetAt: Date };
type RateLimitStore = {
  query: (sql: Prisma.Sql) => Promise<DatabaseBucket[]>;
  execute: (sql: Prisma.Sql) => Promise<unknown>;
};

const databaseStore: RateLimitStore = {
  query: (sql) => prisma.$queryRaw<DatabaseBucket[]>(sql),
  execute: (sql) => prisma.$executeRaw(sql),
};

export function createSharedRateLimiter({
  scope, windowMs, max, maxEntries, store,
}: RateLimiterOptions & { scope: string; store?: RateLimitStore }) {
  if (!store && isDemoMode()) {
    const memory = createRateLimiter({ windowMs, max, maxEntries });
    return {
      async check(key: string) { return memory.check(key); },
      async reset(key: string) { memory.reset(key); },
    };
  }

  const db = store ?? databaseStore;
  let nextCleanup = 0;
  // 固定索引键长度，避免将邮箱、IP 明文写入限流表。
  function bucketKey(key: string) {
    return `${scope}:${createHash("sha256").update(key).digest("hex")}`;
  }

  const now = Prisma.sql`(statement_timestamp() AT TIME ZONE 'UTC')`;
  return {
    async check(key: string): Promise<RateLimitResult> {
      // 仅按数据库时间清理过期窗口，不能因容量限制淘汰仍有效的配额。
      const localTime = Date.now();
      if (localTime >= nextCleanup) {
        nextCleanup = localTime + 60_000;
        await db.execute(Prisma.sql`DELETE FROM rate_limit_buckets WHERE reset_at <= ${now}`);
      }

      const [bucket] = await db.query(Prisma.sql`
        INSERT INTO rate_limit_buckets AS b (key, count, reset_at)
        VALUES (${bucketKey(key)}, 1, ${now} + ${windowMs}::double precision * INTERVAL '1 millisecond')
        ON CONFLICT (key) DO UPDATE SET
          count = CASE WHEN b.reset_at <= ${now} THEN 1 ELSE b.count + 1 END,
          reset_at = CASE WHEN b.reset_at <= ${now} THEN EXCLUDED.reset_at ELSE b.reset_at END
        RETURNING count, reset_at AT TIME ZONE 'UTC' AS "resetAt"
      `);
      return {
        allowed: bucket.count <= max,
        remaining: Math.max(0, max - bucket.count),
        resetAt: bucket.resetAt.getTime(),
      };
    },
    async reset(key: string) {
      await db.execute(Prisma.sql`DELETE FROM rate_limit_buckets WHERE key = ${bucketKey(key)}`);
    },
  };
}
