import "server-only";

import { unstable_cache } from "next/cache";

import { requireUser } from "@/lib/auth/session";

import type { Tag } from "./tags";

const ONE_HOUR = 60 * 60;

/**
 * Wraps an async DB query so its result is memoised by Next.js' data cache,
 * keyed by the current user id. Tag-based invalidation is the primary
 * freshness mechanism — the time-based revalidate is just a safety net for
 * cases where a mutation slipped past us (e.g. a row edited via Drizzle
 * Studio).
 *
 * `key` is a stable identifier for the query (used as part of the cache
 * key alongside `userId`). `tags` are bound to the cache entry so that a
 * matching `revalidateTag` call from a server action drops it.
 *
 * The returned function also carries `.fresh(userId)`, which runs the same
 * query with neither cache nor session. It trusts `userId`: only call it from
 * server code that has already authenticated the caller.
 */
export function cachedQuery<T>(
  key: string,
  tags: Tag[],
  fetcher: (userId: string) => Promise<T>,
  options?: { revalidate?: number },
): (() => Promise<T>) & { fresh: (userId: string) => Promise<T> } {
  const cached = unstable_cache(fetcher, [key], {
    tags,
    revalidate: options?.revalidate ?? ONE_HOUR,
  });

  const read = async () => {
    const user = await requireUser();
    return cached(user.id);
  };
  return Object.assign(read, { fresh: fetcher });
}
