/**
 * "Ticket stub" stats for the add-a-game moment: what this save added to the user's
 * collection. Take a `collectionSnapshot` BEFORE writing attendance, then diff it
 * with `ticketStats` AFTER — new stadiums, new teams, first league/playoff game, and
 * round-number milestones fall out of the difference. Lean selects only.
 */
import { prisma } from "./db";

export interface CollectionSnapshot {
  games: number;
  venues: Set<number>;
  teams: Set<number>;
  leagues: Set<number>;
  playoffs: number;
}

export interface TicketLogo {
  url: string | null;
  alt: string;
}

export interface TicketMilestone {
  kind: "round" | "league" | "playoff" | "venue" | "team";
  label: string;
  detail?: string;
  logos?: TicketLogo[];
}

export interface TicketStats {
  /** The user's game count after this save — the number printed on the ticket. */
  gameNumber: number;
  milestones: TicketMilestone[];
}

export async function collectionSnapshot(userId: string): Promise<CollectionSnapshot> {
  const games = await prisma.game.findMany({
    where: { attendances: { some: { userId } } },
    select: { venueId: true, homeTeamId: true, awayTeamId: true, leagueId: true, isPostseason: true },
  });
  const snap: CollectionSnapshot = {
    games: games.length,
    venues: new Set(),
    teams: new Set(),
    leagues: new Set(),
    playoffs: 0,
  };
  for (const g of games) {
    if (g.venueId != null) snap.venues.add(g.venueId);
    if (g.homeTeamId != null) snap.teams.add(g.homeTeamId);
    if (g.awayTeamId != null) snap.teams.add(g.awayTeamId);
    snap.leagues.add(g.leagueId);
    if (g.isPostseason) snap.playoffs++;
  }
  return snap;
}

const ROUND = [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function listNames(names: string[], max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} +${names.length - max}`;
}

export async function ticketStats(userId: string, before: CollectionSnapshot): Promise<TicketStats> {
  const after = await collectionSnapshot(userId);
  const milestones: TicketMilestone[] = [];

  const round = ROUND.filter((n) => before.games < n && after.games >= n).pop();
  if (round) milestones.push({ kind: "round", label: `Game No. ${round}`, detail: "A round number for the record book." });

  const newLeagues = [...after.leagues].filter((id) => !before.leagues.has(id));
  if (newLeagues.length) {
    const leagues = await prisma.league.findMany({ where: { id: { in: newLeagues } }, select: { code: true } });
    for (const l of leagues) milestones.push({ kind: "league", label: `Your first ${l.code} game` });
  }

  if (before.playoffs === 0 && after.playoffs > 0) {
    milestones.push({ kind: "playoff", label: "Your first playoff game" });
  }

  const newVenues = [...after.venues].filter((id) => !before.venues.has(id));
  if (newVenues.length) {
    const venues = await prisma.venue.findMany({ where: { id: { in: newVenues } }, select: { name: true } });
    const names = venues.map((v) => v.name);
    milestones.push(
      names.length === 1
        ? { kind: "venue", label: "New stadium", detail: `${names[0]} · your ${ordinal(after.venues.size)}` }
        : { kind: "venue", label: `${names.length} new stadiums`, detail: listNames(names) }
    );
  }

  const newTeams = [...after.teams].filter((id) => !before.teams.has(id));
  if (newTeams.length) {
    const teams = await prisma.team.findMany({
      where: { id: { in: newTeams } },
      select: { nickname: true, name: true, logoUrl: true },
      orderBy: { nickname: "asc" },
    });
    milestones.push({
      kind: "team",
      label: teams.length === 1 ? `First time seeing the ${teams[0].nickname}` : `${teams.length} new teams collected`,
      detail: teams.length === 1 ? undefined : listNames(teams.map((t) => t.nickname)),
      logos: teams.slice(0, 8).map((t) => ({ url: t.logoUrl, alt: t.name })),
    });
  }

  return { gameNumber: after.games, milestones };
}
