/**
 * Year-in-review ("Wrapped") — one user's attended games for a calendar year, derived
 * on read like every other stat. Year = the game's local date year (not seasonYear), so
 * an NFL game in January counts toward the year it was played.
 *
 * Privacy: uses BASE_GAME_SELECT (no notes). Friend counts only expose a number of
 * shared games, never another user's games or notes.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  BASE_GAME_SELECT,
  attendedByUser,
  toLite,
  recordOverGames,
  type GameLite,
  type Record2,
  type TeamLite,
} from "./stats";
import { liveVideos, swing, type GameMoments, type GameVideo, type KeyPlay } from "./moments";
import { nhlClipFiles, type GameClips, type LeagueClip } from "./league-clips";
import { NOT_A_PLAY, PLAY_WORD, playsOnYouTubeOnly } from "./youtube-clips";

export interface WrappedPlayer {
  id: number;
  name: string;
  headshotUrl: string | null;
  position: string | null;
  games: number;
  isMvp: boolean;
}

export interface WrappedData {
  year: number;
  totalGames: number;
  perLeague: { code: string; count: number }[];
  record: Record2;
  longestWinStreak: number;
  /** Favorite-team results in date order, for the game-by-game W/L strip. */
  results: { result: "W" | "L" | "T"; date: string; opponent: TeamLite | null }[];
  /** Every team seen this year (most-seen first), for the cover marquee. */
  teamsThisYear: TeamLite[];
  topTeam: { team: TeamLite; games: number } | null;
  teamsSeen: number;
  newTeams: TeamLite[]; // first time ever seeing them in person
  venues: number;
  newVenues: string[];
  topVenue: { name: string; city: string | null; games: number } | null;
  busiestMonth: { month: number; games: number } | null; // month 0-11
  bestWin: GameLite | null; // biggest favorite-team win
  heartbreaker: GameLite | null; // closest favorite-team loss
  /** The highest-scoring game in each league you saw (totals only compare within a sport), most-attended league first. */
  highestScoring: GameLite[];
  playoffGames: number;
  firstGame: GameLite | null;
  lastGame: GameLite | null;
  playersSeen: number;
  topPlayer: WrappedPlayer | null;
  mvps: WrappedPlayer[];
  topFriend: { username: string | null; name: string | null; image: string | null; games: number } | null;
  /** Recap headline/photo/key play per game this year (only games that have them). */
  moments: Record<number, GameMoments>;
  /** The newspaper slide: a lead story (with photo), then up to 7 more headlines. */
  frontPage: { lead: GameLite | null; more: GameLite[] };
  /** The single biggest play of the year, favoring plays that helped the user's teams. */
  momentOfYear: { game: GameLite; play: KeyPlay; photo: WrappedPhoto | null; clip: WrappedClip | null } | null;
  /** The next-best plays of the year (after the moment), up to 5, each with a photo when one exists. */
  highlightReel: { game: GameLite; play: KeyPlay; photo: WrappedPhoto | null; clip: WrappedClip | null }[];
  /** "Your year in pictures": recap photos + play stills, chronological. */
  photos: WrappedPhoto[];
  /** ESPN's photo of the stadium the stadiums slide features. */
  venuePhoto: { src: string; name: string } | null;
  /** ESPN clips from the year's games still within their licensing window. */
  videos: { game: GameLite; video: GameVideo }[];
  /** "Your year in clips": short highlight clips, reels-style, best first. */
  clips: WrappedClip[];
  /** Stadium-to-stadium path for the year, when the user actually traveled. */
  roadTrip: RoadTrip | null;
}

/**
 * One short highlight clip. `mp4`/`hls` play inline (muted loops, reels); `embed` is
 * the league's or ESPN's own player for clips we only have as a player page.
 */
export interface WrappedClip {
  key: string;
  source: "mlb" | "nhl" | "youtube" | "espn";
  headline: string;
  date: string; // YYYY-MM-DD
  gameId: number;
  thumbnail: string | null;
  mp4: string | null;
  hls: string | null;
  embed: string | null;
  page: string;
  seconds: number | null;
  /** The team the clip is about, when we can tell. */
  team: TeamLite | null;
  /** Who posted it, for YouTube clips ("Buffalo Bills"). */
  credit: string | null;
  /** 9:16 (YouTube Shorts). */
  vertical: boolean;
  /** Players it shows (tagged by the league, or named in the title). */
  players: string[];
  /** Won't play embedded (NFL footage): shown as a still that opens on YouTube. */
  external: boolean;
}

export interface RoadTrip {
  stops: { name: string; city: string | null; state: string | null; lat: number; lng: number; date: string; color: string | null }[];
  miles: number;
  states: number;
}

/** One photo for the slides: a recap photo or a clip still, playable when the clip is live. */
export interface WrappedPhoto {
  src: string;
  caption: string | null;
  date: string; // YYYY-MM-DD
  gameId: number;
  /** The ESPN clip this still came from, only while ESPN still serves it. */
  video: GameVideo | null;
}

const yearOf = (g: GameLite) => Number(g.date.slice(0, 4));

export async function getWrapped(userId: string, year: number): Promise<WrappedData> {
  const [all, favUser] = await Promise.all([
    prisma.game
      .findMany({ where: attendedByUser(userId), select: BASE_GAME_SELECT })
      .then((gs) => gs.map(toLite)),
    prisma.user.findUnique({ where: { id: userId }, select: { favoriteTeams: { select: { id: true } } } }),
  ]);
  const followed = new Set((favUser?.favoriteTeams ?? []).map((t) => t.id));

  const games = all.filter((g) => yearOf(g) === year).sort((a, b) => a.date.localeCompare(b.date));
  const before = all.filter((g) => yearOf(g) < year);
  const ids = games.map((g) => g.id);

  // --- leagues, record, streak ---------------------------------------------
  const leagueCounts = new Map<string, number>();
  for (const g of games) leagueCounts.set(g.leagueCode, (leagueCounts.get(g.leagueCode) ?? 0) + 1);

  const result = (g: GameLite) => {
    const homeF = g.home && followed.has(g.home.id);
    const awayF = g.away && followed.has(g.away.id);
    if (homeF === awayF || g.homeScore == null || g.awayScore == null) return null;
    const us = homeF ? g.homeScore : g.awayScore;
    const them = homeF ? g.awayScore : g.homeScore;
    return { diff: us - them };
  };

  let run = 0;
  let longestWinStreak = 0;
  let bestWin: GameLite | null = null;
  let bestWinDiff = 0;
  let heartbreaker: GameLite | null = null;
  let heartDiff = -Infinity;
  for (const g of games) {
    const r = result(g);
    if (!r || r.diff === 0) continue;
    if (r.diff > 0) {
      run++;
      longestWinStreak = Math.max(longestWinStreak, run);
      if (r.diff > bestWinDiff) [bestWin, bestWinDiff] = [g, r.diff];
    } else {
      run = 0;
      if (r.diff > heartDiff) [heartbreaker, heartDiff] = [g, r.diff];
    }
  }

  // --- teams -----------------------------------------------------------------
  const teamCounts = new Map<number, { team: TeamLite; games: number }>();
  for (const g of games)
    for (const t of [g.home, g.away]) {
      if (!t) continue;
      const e = teamCounts.get(t.id) ?? { team: t, games: 0 };
      e.games++;
      teamCounts.set(t.id, e);
    }
  // Ties go to a favorite team — "your" team should win the top spot.
  const topTeam =
    [...teamCounts.values()].sort(
      (a, b) =>
        b.games - a.games ||
        Number(followed.has(b.team.id)) - Number(followed.has(a.team.id)) ||
        a.team.name.localeCompare(b.team.name)
    )[0] ?? null;
  const seenBefore = new Set(before.flatMap((g) => [g.home?.id, g.away?.id]).filter((x) => x != null));
  const newTeams = [...teamCounts.values()].map((e) => e.team).filter((t) => !seenBefore.has(t.id));

  // --- venues ----------------------------------------------------------------
  const venueCounts = new Map<string, { name: string; city: string | null; games: number }>();
  for (const g of games) {
    if (!g.venueName) continue;
    const e = venueCounts.get(g.venueName) ?? { name: g.venueName, city: g.venueCity, games: 0 };
    e.games++;
    venueCounts.set(g.venueName, e);
  }
  const venuesBefore = new Set(before.map((g) => g.venueName).filter(Boolean));
  const newVenues = [...venueCounts.keys()].filter((v) => !venuesBefore.has(v));
  const topVenue = [...venueCounts.values()].sort((a, b) => b.games - a.games)[0] ?? null;

  // --- months / scoring ------------------------------------------------------
  const monthCounts = new Array(12).fill(0);
  for (const g of games) monthCounts[Number(g.date.slice(5, 7)) - 1]++;
  const maxMonth = Math.max(...monthCounts);
  const busiestMonth = games.length ? { month: monthCounts.indexOf(maxMonth), games: maxMonth } : null;

  const scored = games.filter((g) => g.homeScore != null && g.awayScore != null);
  const total = (g: GameLite) => (g.homeScore ?? 0) + (g.awayScore ?? 0);
  // Highest-scoring is only comparable within a sport: one per league, the league you
  // saw most first.
  const highestScoring = [...leagueCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([l]) => scored.filter((g) => g.leagueCode === l).sort((a, b) => total(b) - total(a))[0])
    .filter((g): g is GameLite => !!g);

  // --- players + friends (only when there's something to look up) ------------
  const [players, friendRows, momentRows, clipRows, venueRows] = ids.length
    ? await Promise.all([
        prisma.gamePlayer.findMany({
          where: { gameId: { in: ids } },
          select: {
            stats: true,
            gameId: true,
            teamId: true,
            player: { select: { id: true, name: true, headshotUrl: true, position: true, isMvp: true } },
          },
        }),
        friendsAtGames(userId, ids),
        // The small extract only — never detailsJson (see moments.ts).
        prisma.game.findMany({ where: { id: { in: ids }, moments: { not: Prisma.DbNull } }, select: { id: true, moments: true } }),
        prisma.game.findMany({ where: { id: { in: ids }, clips: { not: Prisma.DbNull } }, select: { id: true, clips: true } }),
        prisma.game.findMany({
          where: { id: { in: ids } },
          select: { id: true, venue: { select: { name: true, city: true, state: true, latitude: true, longitude: true } } },
        }),
      ])
    : [[], null, [], [], []];

  const moments: Record<number, GameMoments> = {};
  for (const r of momentRows) if (r.moments) moments[r.id] = r.moments as unknown as GameMoments;

  // League clips per game, main angles before alternates ("Field View", "Statcast").
  const ALT = /field view|alternate|angle|statcast|breaking down|pitch ?cast|sounds of/i;
  const leagueClips: Record<number, LeagueClip[]> = {};
  for (const r of clipRows) {
    // (YouTube titles re-checked against today's filter: clips stored before it was tightened.)
    const list = ((r.clips as unknown as GameClips | null)?.clips ?? []).filter(
      (c) =>
        c.headline &&
        !(c.source === "youtube" && NOT_A_PLAY.test(c.headline)) &&
        // The opponent's play on one of ours ("Philly forces a fumble vs. Josh Allen!").
        !(c.source === "youtube" && c.players.some((p) => opponentDidIt(c.headline, p))) &&
        // League channels post every game at once, and talk too: a play, by full name.
        !((c.credit === "NFL" || c.credit === "NBA") && !PLAY_WORD.test(c.headline)) &&
        !((c.credit === "NFL" || c.credit === "NBA") &&
          !c.players.some((p) => c.headline.toLowerCase().includes(p.replace(/\s+(Jr|Sr|II|III|IV)\.?$/i, "").toLowerCase()))) &&
        !/\b(talks|speaks|discusses|chats)\b/i.test(c.headline) // the manager on the game, not the game
    );
    leagueClips[r.id] = [...list.filter((c) => !ALT.test(c.headline)), ...list.filter((c) => ALT.test(c.headline))];
  }
  // Which team a clip is about: its tagged players, looked up in that game's box score.
  const normName = (n: string) => n.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
  const playerTeam = new Map<string, number>();
  for (const gp of players) if (gp.teamId) playerTeam.set(`${gp.gameId}|${normName(gp.player.name)}`, gp.teamId);
  const clipTeam = (g: GameLite, c: LeagueClip): TeamLite | null => {
    // A team's own channel posted it: it's about that team.
    if (c.side) return c.side === "home" ? g.home : g.away;
    for (const name of c.players) {
      const id = playerTeam.get(`${g.id}|${normName(name)}`);
      if (id != null) return g.home?.id === id ? g.home : g.away?.id === id ? g.away : null;
    }
    return null;
  };
  const toClip = (g: GameLite, c: LeagueClip, team: TeamLite | null): WrappedClip => ({
    key: `${c.source}-${c.id}`,
    source: c.source,
    headline: c.headline,
    date: g.date,
    gameId: g.id,
    thumbnail: c.thumbnail,
    mp4: c.mp4,
    hls: c.hls,
    embed: c.embed,
    page: c.page,
    seconds: c.seconds,
    team,
    credit: c.credit ?? null,
    vertical: !!c.vertical,
    players: c.players,
    external: c.source === "youtube" && playsOnYouTubeOnly(g.leagueCode, c),
  });

  // Moment of the year: biggest win-probability swing that HELPED one of the user's
  // teams; a decisive score (no win-prob data, e.g. NHL) counts as a modest swing,
  // more if it came in overtime. Falls back to any team when none helped theirs.
  const helpedFollowed = (g: GameLite, k: KeyPlay) => {
    const t = k.side === "home" ? g.home : k.side === "away" ? g.away : null;
    return t != null && followed.has(t.id);
  };
  // Drama weighting: a late play (final period / 9th+ / OT) or one that all but sealed
  // it (helped side ends ≥95%) beats an equal swing from the 5th inning.
  const late = (k: KeyPlay) => /OT|Q4|3rd period|\b(9|1\d)th\b/.test(k.when ?? "");
  const sealed = (k: KeyPlay) =>
    k.homeWpAfter != null && (k.side === "away" ? 1 - k.homeWpAfter : k.homeWpAfter) >= 0.95;
  // Highlight-worthy plays (homers, TDs, goals, takeaways) beat routine outs and
  // turnovers of similar size — "grounded out to short" can swing odds but isn't a memory.
  const BIG = /homered|grand slam|TOUCHDOWN|field goal is GOOD|field goal is No Good|\bGoal\b|scored|three point|dunk|INTERCEPT|FUMBLE|safety|blocked|walk-?off|struck out .* to end/i;
  const ROUTINE = /grounded out|flied out|lined out|popped out|fouled out|lost ball|bad pass|traveling|offensive foul|kneels|punts/i;
  const flavor = (k: KeyPlay) => (BIG.test(k.text) ? 0.12 : ROUTINE.test(k.text) && !late(k) ? -0.12 : 0);
  const playScore = (k: KeyPlay) =>
    (swing(k) ?? (k.when?.includes("OT") ? 0.35 : 0.2)) + (late(k) ? 0.1 : 0) + (sealed(k) ? 0.1 : 0) + flavor(k);
  const candidates = games.flatMap((g) => {
    const m = moments[g.id];
    const plays = (m?.plays?.length ? m.plays : m?.keyPlay ? [m.keyPlay] : []).filter(
      (k) => !/^\s*end (game|of)/i.test(k.text) // ESPN's "END GAME" marker isn't a play
    );
    return plays.map((play) => ({ game: g, play }));
  });
  const byDrama = (list: typeof candidates) => [...list].sort((a, b) => playScore(b.play) - playScore(a.play));
  const forYou = byDrama(candidates.filter((c) => helpedFollowed(c.game, c.play)));
  const momentOfYear = forYou[0] ?? byDrama(candidates)[0] ?? null;

  // Highlight reel: the next best plays that went your way, at most 2 per game so one
  // wild game doesn't take over; topped up with any big plays if that's too few.
  const reel: typeof candidates = [];
  const perGame = new Map<number, number>();
  for (const c of [...forYou, ...byDrama(candidates)]) {
    if (reel.length === 5) break;
    if (c === momentOfYear || reel.includes(c)) continue;
    if (c.play.text === momentOfYear?.play.text) continue;
    if ((perGame.get(c.game.id) ?? 0) >= 2) continue;
    perGame.set(c.game.id, (perGame.get(c.game.id) ?? 0) + 1);
    reel.push(c);
  }
  // A photo for a play: the still from the clip that shows it (playable while live),
  // else the game's recap photo.
  const now = Date.now();
  const photoForPlay = (g: GameLite, play: KeyPlay): WrappedPhoto | null => {
    const m = moments[g.id];
    const clip = clipForPlay(play, (m?.videos ?? []).filter((v) => v.thumbnail));
    if (clip?.thumbnail)
      return { src: clip.thumbnail, caption: clip.headline, date: g.date, gameId: g.id, video: liveVideos(m, now).includes(clip) ? clip : null };
    if (m?.image) return { src: m.image.url, caption: m.headline, date: g.date, gameId: g.id, video: null };
    return null;
  };
  // Clips that only play on YouTube itself (NFL footage) are left out entirely.
  const youtubeOnly = (g: GameLite, c: LeagueClip) => c.source === "youtube" && playsOnYouTubeOnly(g.leagueCode, c);
  // The league's clip of a play (MLB / NHL), matched by the players it names.
  const sideTeam = (g: GameLite, k: KeyPlay) => (k.side === "home" ? g.home : k.side === "away" ? g.away : null);
  const leagueClipFor = (g: GameLite, play: KeyPlay): WrappedClip | null => {
    const c = clipForPlay(play, (leagueClips[g.id] ?? []).filter((c) => !youtubeOnly(g, c)));
    return c ? toClip(g, c, sideTeam(g, play) ?? clipTeam(g, c)) : null;
  };
  // Show the reel in the order it happened.
  const highlightReel = reel
    .sort((a, b) => a.game.date.localeCompare(b.game.date))
    .map((c) => ({ ...c, photo: photoForPlay(c.game, c.play), clip: leagueClipFor(c.game, c.play) }));

  // Clips about the user's own teams first; ones naming the opponent ("…goal for
  // Panthers") last. Within each group, newest games first.
  const aboutOpponent = (g: GameLite, headline: string) => {
    const opp = [g.home, g.away].filter((t) => t && !followed.has(t.id));
    const mine = [g.home, g.away].filter((t) => t && followed.has(t.id));
    const names = (ts: (TeamLite | null)[]) => ts.flatMap((t) => (t ? [t.nickname] : []));
    const has = (n: string) => headline.toLowerCase().includes(n.toLowerCase());
    return names(opp).some(has) && !names(mine).some(has);
  };
  const videos = games
    .flatMap((g) => liveVideos(moments[g.id]).map((video) => ({ game: g, video })))
    .sort(
      (a, b) =>
        Number(aboutOpponent(a.game, a.video.headline)) - Number(aboutOpponent(b.game, b.video.headline)) ||
        b.game.date.localeCompare(a.game.date)
    )
    .slice(0, 6);

  // Your year in clips (reels): the moment first, then up to 15 more with every league
  // you saw getting an equal turn — its biggest plays (the reel's) first, then clips
  // spread across its season, one per game before any game gets a second. Your
  // teams' clips only (or unknown-team ones; never the opponent's). They play in the
  // order they happened. Live ESPN clips fill in when there's still room.
  const MAX_SHORTS = 16;
  const momentClip = momentOfYear ? leagueClipFor(momentOfYear.game, momentOfYear.play) : null;
  const shorts: WrappedClip[] = [];
  const taken = new Set<string>();
  // One clip per player per game: teams post the same play twice ("Thankful for
  // T-BASS!" / "TYLER BASS FOR THE WIN!!!"), MLB a play and its milestone.
  const shownPlayers = new Set<string>();
  const add = (c: WrappedClip | null): boolean => {
    if (!c || taken.has(c.key) || shorts.length >= MAX_SHORTS) return false;
    if (c.players.some((p) => shownPlayers.has(`${c.gameId}|${p}`))) return false;
    taken.add(c.key);
    for (const p of c.players) shownPlayers.add(`${c.gameId}|${p}`);
    shorts.push(c);
    return true;
  };
  add(momentClip);

  const clipsOf = (g: GameLite) =>
    leagueClips[g.id]
      .filter((c) => !ALT.test(c.headline) && !youtubeOnly(g, c))
      .map((c) => toClip(g, c, clipTeam(g, c)))
      .filter((c) => !c.team || followed.has(c.team.id) || ![g.home, g.away].some((t) => t && followed.has(t.id)))
      // Plays that name a player ("Josh Allen finds …") before the rest.
      .sort((a, b) => Number(b.players.length > 0) - Number(a.players.length > 0));
  const leagueOf = new Map(games.map((g) => [g.id, g.leagueCode]));
  const queues = new Map<string, WrappedClip[]>();
  const enqueue = (c: WrappedClip | null) => {
    if (!c) return;
    const l = leagueOf.get(c.gameId) ?? "";
    queues.set(l, [...(queues.get(l) ?? []), c]);
  };
  for (const r of highlightReel) enqueue(r.clip);
  const byLeague = new Map<string, WrappedClip[][]>();
  for (const g of [...games].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!leagueClips[g.id]?.length) continue;
    const list = clipsOf(g);
    if (list.length) byLeague.set(g.leagueCode, [...(byLeague.get(g.leagueCode) ?? []), list]);
  }
  for (const lists of byLeague.values()) {
    // "Spread" order (first, last, middle, quarters, …): any number of picks covers the season.
    // Clips that name a player ("Fannin scores!") before ones that don't ("MC Lyte in
    // the house!"), across the whole season.
    const games = spread(lists);
    for (const named of [true, false])
      for (let round = 0; round < 4; round++)
        for (const list of games) enqueue(list.filter((c) => c.players.length > 0 === named)[round] ?? null);
  }
  // Leagues take turns; a league whose next clip is a repeat moves on to its next one.
  const order = [...queues.keys()].sort(
    (a, b) => Number(b === momentOfYear?.game.leagueCode) - Number(a === momentOfYear?.game.leagueCode)
  );
  const pos = new Map(order.map((l) => [l, 0]));
  for (let more = true; more && shorts.length < MAX_SHORTS; ) {
    more = false;
    for (const l of order) {
      const q = queues.get(l)!;
      let p = pos.get(l)!;
      while (p < q.length && !add(q[p])) p++;
      if (p < q.length) {
        p++;
        more = true;
      }
      pos.set(l, p);
    }
  }
  // The moment leads; the rest play in the order they happened.
  const momentFirst = momentClip && shorts[0] === momentClip ? 1 : 0;
  shorts.splice(momentFirst, Infinity, ...shorts.slice(momentFirst).sort((a, b) => a.date.localeCompare(b.date)));
  for (const { game: g, video: v } of videos) {
    const id = v.url.match(/[?&/]id[=/](\d+)/)?.[1];
    if (!id) continue;
    add({
      key: `espn-${id}`,
      source: "espn",
      headline: v.headline,
      date: g.date,
      gameId: g.id,
      thumbnail: v.thumbnail,
      mp4: null,
      hls: null,
      embed: `https://www.espn.com/core/video/iframe/_/id/${id}/endcard/false`,
      page: v.url,
      seconds: v.duration ?? null,
      team: null,
      credit: null,
      vertical: false,
      players: [],
      external: false,
    });
  }

  // Road trip: the year's stadiums in the order you went, when you actually traveled
  // (3+ stadiums and 400+ miles between them; a season of home games isn't a trip).
  const venueOf = new Map(venueRows.map((r) => [r.id, r.venue]));
  const stops: RoadTrip["stops"] = [];
  for (const g of games) {
    const v = venueOf.get(g.id);
    if (!v || v.latitude == null || v.longitude == null) continue;
    if (stops.length && stops[stops.length - 1].name === v.name) continue;
    const home = g.home;
    stops.push({
      name: v.name,
      city: v.city,
      state: v.state,
      lat: v.latitude,
      lng: v.longitude,
      date: g.date,
      color: home?.primaryColor ?? null,
    });
  }
  let miles = 0;
  for (let k = 1; k < stops.length; k++) miles += haversineMiles(stops[k - 1], stops[k]);
  const distinctStops = new Set(stops.map((x) => x.name)).size;
  const roadTrip: RoadTrip | null =
    distinctStops >= 3 && miles >= 400
      ? { stops, miles: Math.round(miles), states: new Set(stops.map((x) => x.state).filter(Boolean)).size }
      : null;

  // Year in pictures: stills of the user's teams' plays rank first, then recap
  // photos, then stills naming the opponent. At most 3 per game for variety; up to
  // 9 photos, shown in date order.
  const pool: (WrappedPhoto & { rank: number })[] = [];
  for (const g of games) {
    const m = moments[g.id];
    if (!m) continue;
    const live = liveVideos(m, now);
    const own: typeof pool = [];
    if (m.image) own.push({ src: m.image.url, caption: m.headline, date: g.date, gameId: g.id, video: null, rank: 2 });
    for (const v of m.videos ?? []) {
      if (!v.thumbnail) continue;
      own.push({
        src: v.thumbnail,
        caption: v.headline,
        date: g.date,
        gameId: g.id,
        video: live.includes(v) ? v : null,
        rank: aboutOpponent(g, v.headline) ? 1 : /game highlights/i.test(v.headline) ? 1.5 : 3,
      });
    }
    pool.push(...own.sort((a, b) => b.rank - a.rank).slice(0, 3));
  }
  // Round-robin: every game's best photo first (so the whole year shows up), then
  // each game's second-best, and so on.
  const seenSrc = new Set<string>();
  const perGameRank = new Map<number, number>();
  const ordered = pool
    .sort((a, b) => b.rank - a.rank || b.date.localeCompare(a.date))
    .filter((p) => !seenSrc.has(p.src) && seenSrc.add(p.src))
    .map((p) => {
      const n = perGameRank.get(p.gameId) ?? 0;
      perGameRank.set(p.gameId, n + 1);
      return { p, n };
    })
    .sort((a, b) => a.n - b.n || b.p.rank - a.p.rank)
    .map(({ p }) => p);
  const photos: WrappedPhoto[] = ordered
    .slice(0, 9)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ rank: _r, ...p }) => p);

  // Stadium photo: the year's first-time venue (the news), else the most-visited one.
  const venueImg = new Map<string, string>();
  for (const g of games) {
    const img = moments[g.id]?.venueImage;
    if (g.venueName && img && !venueImg.has(g.venueName)) venueImg.set(g.venueName, img);
  }
  const featuredVenue = [...newVenues, topVenue?.name].find((v) => v && venueImg.has(v)) ?? null;
  const venuePhoto = featuredVenue ? { src: venueImg.get(featuredVenue)!, name: featuredVenue } : null;

  // Front page: lead with the moment-of-the-year game, else the best win, else any
  // game with a photo; then up to 4 more headlines in date order.
  const withHeadline = games.filter((g) => moments[g.id]?.headline);
  const hasPhoto = (g: GameLite | null | undefined) => !!(g && moments[g.id]?.image && moments[g.id]?.headline);
  const lead =
    [momentOfYear?.game, bestWin, ...withHeadline].find((g) => hasPhoto(g)) ?? withHeadline[0] ?? null;
  // The rest of the year's headlines, in date order (the carousel pages through them).
  const frontPage = { lead, more: withHeadline.filter((g) => g.id !== lead?.id).slice(-7) };

  const byPlayer = new Map<number, WrappedPlayer & { weight: number }>();
  for (const gp of players) {
    const stats = (gp.stats ?? {}) as Record<string, number>;
    const weight = Object.values(stats).reduce((s, v) => s + (typeof v === "number" ? Math.abs(v) : 0), 0);
    if (weight === 0) continue; // DNP / roster-only lines
    const e = byPlayer.get(gp.player.id) ?? { ...gp.player, games: 0, weight: 0 };
    e.games++;
    e.weight += weight;
    byPlayer.set(gp.player.id, e);
  }
  const ranked = [...byPlayer.values()].sort(
    (a, b) => b.games - a.games || Number(b.isMvp) - Number(a.isMvp) || b.weight - a.weight
  );
  const strip = ({ weight: _w, ...p }: WrappedPlayer & { weight: number }): WrappedPlayer => p;

  // NHL clips play from their file rather than NHL's player (which runs an ad first).
  const nhl = [momentClip, ...shorts, ...highlightReel.map((r) => r.clip)].filter(
    (c): c is WrappedClip => c?.source === "nhl"
  );
  if (nhl.length) {
    const files = await nhlClipFiles(nhl.map((c) => c.key.slice("nhl-".length)));
    for (const c of nhl) {
      const mp4 = files.get(c.key.slice("nhl-".length));
      if (mp4) Object.assign(c, { mp4, embed: null });
    }
  }

  return {
    year,
    totalGames: games.length,
    perLeague: [...leagueCounts.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count),
    record: recordOverGames(games, followed),
    longestWinStreak,
    results: games.flatMap((g) => {
      const r = result(g);
      if (!r) return [];
      const homeF = g.home != null && followed.has(g.home.id);
      return [{ result: r.diff > 0 ? ("W" as const) : r.diff < 0 ? ("L" as const) : ("T" as const), date: g.date, opponent: homeF ? g.away : g.home }];
    }),
    teamsThisYear: [...teamCounts.values()].sort((a, b) => b.games - a.games).map((e) => e.team),
    topTeam,
    teamsSeen: teamCounts.size,
    newTeams,
    venues: venueCounts.size,
    newVenues,
    topVenue,
    busiestMonth,
    bestWin,
    heartbreaker,
    highestScoring,
    playoffGames: games.filter((g) => g.isPostseason).length,
    firstGame: games[0] ?? null,
    lastGame: games[games.length - 1] ?? null,
    playersSeen: byPlayer.size,
    topPlayer: ranked[0] ? strip(ranked[0]) : null,
    mvps: ranked.filter((p) => p.isMvp).map(strip),
    topFriend: friendRows,
    moments,
    frontPage,
    momentOfYear: momentOfYear
      ? { ...momentOfYear, photo: photoForPlay(momentOfYear.game, momentOfYear.play), clip: momentClip }
      : null,
    highlightReel,
    videos,
    photos,
    venuePhoto,
    clips: shorts,
    roadTrip,
  };
}

function haversineMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The friend who was at the most of these games with you (counts only). */
async function friendsAtGames(userId: string, gameIds: number[]) {
  const ships = await prisma.friendship.findMany({
    where: { status: "accepted", OR: [{ requesterId: userId }, { addresseeId: userId }] },
    select: { requesterId: true, addresseeId: true },
  });
  const friendIds = ships.map((f) => (f.requesterId === userId ? f.addresseeId : f.requesterId));
  if (!friendIds.length) return null;
  const counts = await prisma.attendance.groupBy({
    by: ["userId"],
    where: { userId: { in: friendIds }, gameId: { in: gameIds } },
    _count: { _all: true },
  });
  const top = counts.sort((a, b) => b._count._all - a._count._all)[0];
  if (!top) return null;
  const u = await prisma.user.findUnique({
    where: { id: top.userId },
    select: { username: true, name: true, image: true },
  });
  return u ? { ...u, games: top._count._all } : null;
}

/** All years with attended games, for the year switcher. */
export async function getWrappedYears(userId: string): Promise<number[]> {
  const rows = await prisma.game.findMany({ where: attendedByUser(userId), select: { date: true } });
  return [...new Set(rows.map((r) => r.date.getUTCFullYear()))].sort((a, b) => b - a);
}

/** The year a Wrapped defaults to: this year, except early in the year (Jan–Feb) → last year. */
export function defaultWrappedYear(now = new Date()) {
  return now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
}

/** Wrapped season: December through February, when the dashboard shows the banner. */
export function isWrappedSeason(now = new Date()) {
  const m = now.getMonth();
  return m === 11 || m < 2;
}

/** "… vs. Josh Allen" / "… on Allen": the play was done TO this player. */
function opponentDidIt(headline: string, player: string): boolean {
  const last = player.split(/\s+/).pop() ?? player;
  return [player, last].some((n) =>
    new RegExp(`\\b(vs\\.?|on|against)\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(headline)
  );
}

/** Reorder so every prefix is spread out: first, middle, quarters, eighths, … */
function spread<T>(xs: T[]): T[] {
  const out: T[] = [];
  const seen = new Set<number>();
  for (let d = 1; out.length < xs.length; d *= 2)
    for (let k = 0; k < d; k++) {
      const i = Math.floor((k * xs.length) / d);
      if (!seen.has(i)) {
        seen.add(i);
        out.push(xs[i]);
      }
    }
  return out;
}

// Play verb (ESPN text) → how a clip title describes that kind of play.
const PLAY_KINDS: [RegExp, RegExp][] = [
  [/\bhomered\b|grand slam/i, /homer|home run|\bHR\b|grand slam|blast|jack|dinger|goes deep|go-ahead|walk-?off|back-to-back/i],
  [/\bdoubled\b/i, /double/i],
  [/\btripled\b/i, /triple/i],
  [/\bsingled\b/i, /single|RBI|knock|base hit|walk-?off/i],
  [/\bstruck out\b|called out on strikes/i, /strikes? out|strikeout|struck out|\bfans\b|punchout|\bK'?s\b|whiff/i],
  [/\bwalked\b/i, /walk/i],
  [/\bstole\b/i, /steal|stole|swipe/i],
  [/grounded out|flied out|lined out|popped out|fouled out|double play|reached on|sacrifice/i, /catch|grab|robs|snag|diving|throw|double play|\bDP\b|play|scoop|stop/i],
];

// Words in ESPN play text that look like names but aren't.
const NOT_NAMES = new Set(
  "Goal Wrist Shot Snap Slap Backhand Tip Deflected Wraparound Poke Power Play Short Handed Empty Net Penalty Shot Bottom Top Inning Quarter Period Field Yard Yards Kick Pass From Rush Fumble Return Recovery Interception Safety Punt Extra Point Center Holder Dump Caught Assists Shotgun Huddle"
    .toLowerCase()
    .split(" ")
);

/**
 * The live ESPN clip that shows this play, if any: a clip whose headline names a
 * player from the play text ("T.Bass 57 yard field goal" ↔ "Tyler Bass hits 57-yarder").
 * Surnames only — first initials are abbreviated in NFL text.
 */
export function clipForPlay<T extends { headline: string; players?: string[] }>(play: KeyPlay, videos: T[]): T | null {
  // Only the first sentence names the actors; assists/kick crews come later.
  const lead = play.text.split(/[.,(]\s|, assists/)[0] ?? play.text;
  const names = lead
    .split(/[^A-Za-zÀ-ÿ'-]+/)
    .filter((w) => w.length >= 4 && /^[A-ZÀ-Ý][a-zà-ÿ'-]/.test(w) && !NOT_NAMES.has(w.toLowerCase()));
  if (!names.length) return null;
  // Same kind of play, not just the same name: "Naylor grounded out" must not take
  // "Cecconi strikes out Josh Naylor". Baseball verbs map to how clip titles say them.
  const kind = PLAY_KINDS.find(([verb]) => verb.test(lead));
  return (
    videos.find((v) =>
      (!kind || kind[1].test(v.headline)) &&
      names.some((n) => new RegExp(`\\b${n.replace(/[-']/g, ".")}\\b`, "i").test(`${v.headline} ${(v.players ?? []).join(" ")}`))
    ) ?? null
  );
}
