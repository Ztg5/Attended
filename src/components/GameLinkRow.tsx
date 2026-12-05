import Link from "next/link";
import { ChevronRight, Trophy } from "lucide-react";
import { TeamLogo } from "./TeamLogo";
import type { GameLite } from "@/lib/stats";

/**
 * Read-only game row that opens the game's box score. Used for someone else's log
 * (a friend's games), so it carries no notes, favorite toggle, or edit controls.
 */
export function GameLinkRow({ g }: { g: GameLite }) {
  const decided = g.homeScore != null && g.awayScore != null;
  const homeWin = decided && (g.homeScore as number) > (g.awayScore as number);
  const awayWin = decided && (g.awayScore as number) > (g.homeScore as number);
  const otLabel = g.leagueCode === "MLB" ? "XI" : "OT";

  return (
    <Link
      href={`/games/${g.id}`}
      className="flex w-full items-center gap-3 border-b border-border px-3 py-2.5 transition-colors last:border-0 hover:bg-surface-2 sm:px-4"
    >
      <span className="tnum w-[4.5rem] shrink-0 text-xs text-muted">{g.date}</span>

      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <TeamLogo url={g.away?.logoUrl ?? null} alt={g.away?.name ?? "away"} size={22} />
        <span className={`truncate ${awayWin ? "font-semibold" : "text-muted"}`}>{g.away?.abbreviation ?? "—"}</span>
        <span className={`tnum ${awayWin ? "font-semibold" : "text-muted"}`}>{g.awayScore ?? "–"}</span>
        <span className="text-faint">@</span>
        <TeamLogo url={g.home?.logoUrl ?? null} alt={g.home?.name ?? "home"} size={22} />
        <span className={`truncate ${homeWin ? "font-semibold" : "text-muted"}`}>{g.home?.abbreviation ?? "—"}</span>
        <span className={`tnum ${homeWin ? "font-semibold" : "text-muted"}`}>{g.homeScore ?? "–"}</span>
      </span>

      <span className="hidden items-center gap-2 text-xs text-muted md:flex">
        {g.isPostseason && <Trophy size={13} style={{ color: "var(--gold)" }} aria-label="Playoffs" />}
        {g.wentToOvertime && <span className="tnum rounded bg-surface-2 px-1 py-0.5">{otLabel}</span>}
        <span className="max-w-[10rem] truncate">{g.venueName ?? ""}</span>
      </span>
      <span className="text-xs uppercase tracking-wide text-faint">{g.leagueCode}</span>
      <ChevronRight size={16} className="shrink-0 text-faint" />
    </Link>
  );
}
