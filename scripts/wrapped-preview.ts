/** Print each user's Wrapped headline for a year (read-only). Usage: --year 2026 */
import { prisma } from "../src/lib/db";
import { getWrapped } from "../src/lib/wrapped";

async function main() {
  const i = process.argv.indexOf("--year");
  const year = i > -1 ? Number(process.argv[i + 1]) : new Date().getFullYear();
  const users = await prisma.user.findMany({ select: { id: true, username: true } });
  for (const u of users) {
    const w = await getWrapped(u.id, year);
    const r = w.record;
    console.log(
      `@${u.username ?? "?"}: ${w.totalGames} games` +
        (r.wins + r.losses ? `, ${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}` : "") +
        (w.topTeam ? `, most-seen: ${w.topTeam.team.name} (${w.topTeam.games})` : "") +
        `, ${w.venues} venues (${w.newVenues.length} new), ${w.newTeams.length} new teams, ${w.playersSeen} players` +
        (w.topPlayer ? `, top player: ${w.topPlayer.name}` : "") +
        (w.topFriend ? `, buddy: @${w.topFriend.username} (${w.topFriend.games})` : "")
    );
    if (w.momentOfYear) console.log(`   ★ ${w.momentOfYear.game.date} [${w.momentOfYear.play.when}] ${w.momentOfYear.play.text}`);
    if (w.frontPage.lead) console.log(`   📰 ${w.moments[w.frontPage.lead.id]?.headline}`);
  }
}
main().finally(() => prisma.$disconnect());
