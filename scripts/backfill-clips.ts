/**
 * Fetch short highlight clips into Game.clips for games someone attended — MLB / NHL
 * from the leagues' APIs, NFL / NBA from the teams' YouTube channels (needs
 * YOUTUBE_API_KEY). Newest games first, so this season fills in before older ones.
 *
 * YouTube's free quota is 10,000 units/day (~45 games). When it runs out the run
 * stops cleanly; run it again the next day and it carries on where it left off.
 *
 *   npm run backfill:clips                       # every attended game missing clips
 *   npm run backfill:clips -- --year 2026        # one calendar year
 *   npm run backfill:clips -- --league NFL,NBA   # just these leagues
 *   npm run backfill:clips -- --since 2018       # NFL/NBA from an earlier year (default 2021)
 *   npm run backfill:clips -- --all              # refetch even games that have clips
 */
import { prisma } from "../src/lib/db";
import { leagueHasClips, syncGameClips } from "../src/lib/league-clips";
import { QuotaError, YOUTUBE_LEAGUES, youtubeDeepPaging, youtubeEnabled, youtubeUnitsUsed } from "../src/lib/youtube-clips";

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > -1 ? process.argv[i + 1] : null;
};
const year = arg("--year") ? Number(arg("--year")) : null;
// Team channels only started posting short play clips around 2021 (YouTube Shorts);
// older NFL/NBA games would spend quota to find nothing.
const since = Number(arg("--since") ?? 2021);
const leagues = (arg("--league") ?? "MLB,NHL,NFL,NBA").split(",").map((s) => s.trim().toUpperCase());
const all = process.argv.includes("--all");

async function main() {
  youtubeDeepPaging();
  if (leagues.some((l) => YOUTUBE_LEAGUES.includes(l)) && !youtubeEnabled())
    console.log("YOUTUBE_API_KEY not set: skipping NFL / NBA.\n");
  const games = await prisma.game.findMany({
    where: {
      league: { code: { in: leagues.filter(leagueHasClips) } },
      status: "final",
      attendances: { some: {} },
      ...(year ? { date: { gte: new Date(`${year}-01-01`), lt: new Date(`${year + 1}-01-01`) } } : {}),
    },
    select: { id: true, date: true, clips: true, league: { select: { code: true } } },
    orderBy: { date: "desc" },
  });
  const todo = games.filter(
    (g) => (all || !g.clips) && !(YOUTUBE_LEAGUES.includes(g.league.code) && g.date.getUTCFullYear() < since)
  );
  console.log(`${todo.length} games to fetch, newest first.\n`);

  let withClips = 0, total = 0, none = 0, done = 0;
  for (const g of todo) {
    try {
      const n = await syncGameClips(g.id, { throwOnQuota: true });
      done++;
      console.log(`${g.date.toISOString().slice(0, 10)} ${g.league.code} #${g.id}: ${n} clips`);
      if (n) { withClips++; total += n; } else none++;
    } catch (e) {
      if (!(e instanceof QuotaError)) throw e;
      console.log(`\nYouTube quota used up for today. ${todo.length - done} games left: run this again tomorrow.`);
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`\n${withClips} games got clips (${total} clips), ${none} without. YouTube units used: ~${youtubeUnitsUsed()}.`);
}
main().finally(() => prisma.$disconnect());
