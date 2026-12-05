/**
 * Extract recap headline / photo / key play from stored details_json into Game.moments.
 * No ESPN calls. Usage:
 *   npm run backfill:moments -- --dry-run        # print what would be saved
 *   npm run backfill:moments                     # write every game with a summary
 *   npm run backfill:moments -- --year 2026      # limit to one calendar year
 */
import { prisma } from "../src/lib/db";
import { extractMoments, swing } from "../src/lib/moments";

const dry = process.argv.includes("--dry-run");
const yi = process.argv.indexOf("--year");
const year = yi > -1 ? Number(process.argv[yi + 1]) : null;

async function main() {
  const where = year
    ? { date: { gte: new Date(`${year}-01-01`), lt: new Date(`${year + 1}-01-01`) } }
    : {};
  const ids = await prisma.game.findMany({ where, select: { id: true }, orderBy: { date: "asc" } });
  let saved = 0, empty = 0, keyPlays = 0, images = 0;
  // One game at a time: summaries are large, so never load them all at once.
  for (const { id } of ids) {
    const g = await prisma.game.findUnique({
      where: { id },
      select: { id: true, date: true, detailsJson: true, league: { select: { code: true } } },
    });
    const m = extractMoments((g?.detailsJson as any)?.summary, g!.league.code);
    if (!m) { empty++; continue; }
    if (m.keyPlay) keyPlays++;
    if (m.image) images++;
    if (dry) {
      const k = m.keyPlay;
      const sw = k ? swing(k) : null;
      console.log(
        `${g!.date.toISOString().slice(0, 10)} ${g!.league.code} | ${m.headline ?? "(no headline)"}\n` +
          (k ? `   ★ [${k.when ?? "?"}] ${k.text}${sw != null ? `  (${Math.round(sw * 100)}% swing)` : " (decisive score)"}\n` : "")
      );
    } else {
      await prisma.game.update({ where: { id }, data: { moments: m as object } });
    }
    saved++;
  }
  console.log(`\n${dry ? "[dry run] " : ""}${saved} games with moments (${images} photos, ${keyPlays} key plays), ${empty} without.`);
}
main().finally(() => prisma.$disconnect());
