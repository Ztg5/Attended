import { prisma } from "@/lib/db";
import { BackLink } from "@/components/BackLink";
import { PageMasthead } from "@/components/PageMasthead";
import { LogTabs } from "./LogTabs";
import { requireUserId } from "@/lib/session";
import type { ScheduleTeamOpt } from "../schedule/page";

export const dynamic = "force-dynamic";

export default async function LogPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const initialMode = (await searchParams).mode === "single" ? "single" : "schedule";
  const userId = await requireUserId();
  const [teams, attendedCount] = await Promise.all([
    prisma.team.findMany({
      include: { league: true },
      orderBy: { name: "asc" },
    }),
    prisma.attendance.count({ where: { userId } }),
  ]);

  const teamsByLeague: Record<string, ScheduleTeamOpt[]> = {};
  for (const t of teams) {
    (teamsByLeague[t.league.code] ??= []).push({
      id: t.id,
      name: t.name,
      nickname: t.nickname,
      abbreviation: t.abbreviation,
      logoUrl: t.logoUrl,
      espnTeamId: t.espnTeamId,
    });
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="mb-1 flex items-center justify-between">
        <BackLink />
      </div>

      <PageMasthead title="Log games" />

      <LogTabs teamsByLeague={teamsByLeague} initialMode={initialMode} attendedCount={attendedCount} />
    </main>
  );
}
