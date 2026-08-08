import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // Prisma needs the Node runtime, not edge.

/**
 * Liveness + keep-warm probe. Point a free external uptime pinger (UptimeRobot,
 * cron-job.org, …) at this every ~4 minutes: the trivial query keeps Neon's
 * free-tier compute from auto-suspending, which is the main source of the ~1s
 * cold-start latency users feel on the first load after the app has been idle.
 *
 * No auth (excluded from the middleware matcher) and no data is exposed.
 */
export async function GET() {
  try {
    await prisma.$queryRawUnsafe("SELECT 1");
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
