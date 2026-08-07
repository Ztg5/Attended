import { PrismaClient, Prisma } from "@prisma/client";

// Reuse a single PrismaClient across hot reloads in dev / across script runs.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Neon's free tier auto-suspends the compute after a few minutes idle. The first
 * request after a suspend can fail to connect before the compute finishes waking,
 * which surfaces to the user as a "server-side exception" (Prisma P1001). We (1) give
 * the driver longer to establish that first connection and (2) transparently retry
 * transient connection errors so a cold start becomes a slightly slower request
 * instead of a 500. See CLAUDE.md → Deployment.
 */
function connectionUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url) return undefined;
  // Bump the connect timeout (Prisma default is 5s) so a waking Neon compute has
  // room to answer. Only add it if the URL doesn't already specify one.
  if (/[?&]connect_timeout=/.test(url)) return url;
  return url + (url.includes("?") ? "&" : "?") + "connect_timeout=15";
}

// Transient, connection-level errors that are worth retrying (the compute is waking
// or a pooled connection was dropped). Query/constraint errors must NOT be retried.
const RETRYABLE_CODES = new Set(["P1001", "P1002", "P1008", "P1017"]);

function isTransientConnectionError(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  if (e instanceof Prisma.PrismaClientKnownRequestError && RETRYABLE_CODES.has(e.code)) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return /can't reach database server|connection.*(closed|reset|terminated)|timed out/i.test(msg);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function createPrisma() {
  const base = new PrismaClient({
    datasourceUrl: connectionUrl(),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  // Retry transient connection failures (e.g. Neon cold start) up to 3 extra times
  // with a short backoff. Non-connection errors propagate immediately.
  return base.$extends({
    query: {
      async $allOperations({ args, query }) {
        let lastError: unknown;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            return await query(args);
          } catch (e) {
            if (!isTransientConnectionError(e)) throw e;
            lastError = e;
            await sleep(300 * (attempt + 1));
          }
        }
        throw lastError;
      },
    },
  });
}

export const prisma = (globalForPrisma.prisma as ReturnType<typeof createPrisma> | undefined) ?? createPrisma();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma as unknown as PrismaClient;
}
