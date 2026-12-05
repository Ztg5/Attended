/**
 * League highlight clips — straight from the leagues, which keep them up for years
 * (ESPN's copies expire within days). The ONLY place that talks to MLB / NHL APIs.
 *
 *  - MLB: statsapi.mlb.com's public game content. Every game has ~15–20 clips
 *    (each homer, big strikeout, defensive play), tagged with players, as MP4/HLS
 *    files MLB serves for playback. We play those inline (muted loops, reels).
 *  - NHL: api-web.nhle.com tags every goal with a clip on NHL's Brightcove account.
 *    NHL's embeddable player runs a pre-roll ad before every clip, so we play the
 *    clip's file directly instead (`nhlClipFiles`, looked up at view time because
 *    Brightcove's file links are signed and expire). The embed stays as a fallback.
 *
 * Short clips only (≤ 75s): one play each, reels-style. Condensed games and long
 * recaps are dropped. Fetched once per game into `Game.clips`; every call is
 * best-effort and a failure just means no clips.
 */
import { prisma } from "./db";
import { QuotaError, YOUTUBE_LEAGUES, youtubeClips, youtubeEnabled } from "./youtube-clips";

export interface LeagueClip {
  source: "mlb" | "nhl" | "youtube";
  id: string;
  headline: string;
  seconds: number | null;
  thumbnail: string | null;
  /** MLB: progressive MP4 (any browser) and HLS (adaptive, Safari/Android). */
  mp4: string | null;
  hls: string | null;
  /** NHL: the league's official embeddable player for this clip. */
  embed: string | null;
  /** The clip on the league's own site. */
  page: string;
  /** Players tagged on the clip (MLB) / the scorer (NHL), for matching to plays. */
  players: string[];
  /** YouTube: whose channel posted it (the clip is about that team). */
  side?: "home" | "away";
  /** YouTube: the channel's name, for the credit ("Buffalo Bills"). */
  credit?: string | null;
  /** YouTube Shorts are 9:16. */
  vertical?: boolean;
}

export interface GameClips {
  v: 1;
  fetchedAt: string;
  clips: LeagueClip[];
}

const MAX_SECONDS = 75;
const MAX_CLIPS = 14;
const NHL_ACCOUNT = "6415718365001";
const NHL_PLAYER = `https://players.brightcove.net/${NHL_ACCOUNT}/D3UCGynRWU_default/index.html`;

export interface ClipGame {
  league: string;
  date: string; // YYYY-MM-DD, local scoreboard date
  homeNickname: string | null;
  awayNickname: string | null;
  homeScore: number | null;
  awayScore: number | null;
}

async function getJson(url: string): Promise<any | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Attended)" }, cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** "Cleveland Guardians" ↔ "Guardians"; tolerant of "D-backs"/"Diamondbacks" style variants. */
const sameTeam = (full: string | null | undefined, nick: string | null) =>
  !!nick && (norm(full).endsWith(norm(nick)) || norm(nick).endsWith(norm(full)));

/** "00:00:28" → 28 */
function hms(d: string | null | undefined): number | null {
  if (!d) return null;
  const parts = d.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts.reduce((t, n) => t * 60 + n, 0);
}

// --- MLB ---------------------------------------------------------------------------

async function mlbClips(g: ClipGame): Promise<LeagueClip[]> {
  const sched = await getJson(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${g.date}`);
  const games: any[] = (sched?.dates ?? []).flatMap((d: any) => d.games ?? []);
  const matches = games.filter(
    (x) => sameTeam(x.teams?.home?.team?.name, g.homeNickname) && sameTeam(x.teams?.away?.team?.name, g.awayNickname)
  );
  // Doubleheaders: the final score tells the two games apart.
  const game =
    matches.find((x) => x.teams?.home?.score === g.homeScore && x.teams?.away?.score === g.awayScore) ?? matches[0];
  if (!game?.gamePk) return [];

  const content = await getJson(`https://statsapi.mlb.com/api/v1/game/${game.gamePk}/content`);
  const items: any[] = content?.highlights?.highlights?.items ?? [];
  const out: LeagueClip[] = [];
  for (const it of items) {
    const seconds = hms(it.duration);
    if (seconds != null && seconds > MAX_SECONDS) continue;
    if (/condensed game|recap|postgame|press conference|interview|\b(talks|speaks|discusses|chats)\b/i.test(`${it.headline} ${it.title}`)) continue;
    const pb: any[] = it.playbacks ?? [];
    const mp4 = pb.find((p) => p.name === "mp4Avc" && /\.mp4$/.test(p.url))?.url ?? null;
    const hls = pb.find((p) => p.name === "hlsCloud" && /\.m3u8$/.test(p.url))?.url ?? null;
    if (!mp4 && !hls) continue;
    const cuts: any[] = it.image?.cuts ?? [];
    const thumb =
      cuts.find((c) => c.aspectRatio === "16:9" && c.width <= 960 && c.width >= 640)?.src ??
      cuts.find((c) => c.aspectRatio === "16:9")?.src ??
      null;
    out.push({
      source: "mlb",
      id: String(it.id ?? it.guid ?? it.slug),
      headline: String(it.headline ?? it.title ?? "").trim(),
      seconds,
      thumbnail: thumb,
      mp4,
      hls,
      embed: null,
      page: it.slug ? `https://www.mlb.com/video/${it.slug}` : "https://www.mlb.com/video",
      players: (it.keywordsAll ?? []).filter((k: any) => k.type === "player_id").map((k: any) => String(k.displayName)),
    });
    if (out.length >= MAX_CLIPS) break;
  }
  return out;
}

// --- NHL ---------------------------------------------------------------------------

/** og:title / og:image from an nhl.com clip page (the API gives ids, not stills). */
async function nhlPageMeta(url: string): Promise<{ title: string | null; image: string | null }> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Attended)" }, cache: "no-store" });
    if (!r.ok) return { title: null, image: null };
    const html = (await r.text()).slice(0, 200_000);
    const meta = (p: string) =>
      html.match(new RegExp(`<meta[^>]+property="og:${p}"[^>]+content="([^"]+)"`))?.[1] ?? null;
    const title = meta("title")?.replace(/\s*\|\s*NHL\.com\s*$/, "") ?? null;
    return { title: title?.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'") ?? null, image: meta("image") };
  } catch {
    return { title: null, image: null };
  }
}

async function nhlClips(g: ClipGame): Promise<LeagueClip[]> {
  const score = await getJson(`https://api-web.nhle.com/v1/score/${g.date}`);
  const game = (score?.games ?? []).find(
    (x: any) => sameTeam(x.homeTeam?.name?.default, g.homeNickname) && sameTeam(x.awayTeam?.name?.default, g.awayNickname)
  );
  if (!game?.id) return [];
  const landing = await getJson(`https://api-web.nhle.com/v1/gamecenter/${game.id}/landing`);
  const goals: any[] = (landing?.summary?.scoring ?? []).flatMap((p: any) => p.goals ?? []);
  const withClip = goals.filter((x) => x.highlightClip && x.highlightClipSharingUrl).slice(0, MAX_CLIPS);
  const metas = await Promise.all(withClip.map((x) => nhlPageMeta(x.highlightClipSharingUrl)));
  return withClip.map((x, k) => {
    const scorer = [x.firstName?.default, x.lastName?.default].filter(Boolean).join(" ") || x.name?.default || "Goal";
    return {
      source: "nhl" as const,
      id: String(x.highlightClip),
      headline: metas[k].title ?? `${scorer} scores`,
      seconds: null,
      thumbnail: metas[k].image,
      mp4: null,
      hls: null,
      embed: `${NHL_PLAYER}?videoId=${x.highlightClip}`,
      page: x.highlightClipSharingUrl,
      players: [scorer],
    };
  });
}

// NHL clip files. The player's public config carries the read-only key Brightcove's
// playback API wants; both it and the (signed, expiring) file links are cached briefly.
const NHL_KEY_TTL = 6 * 3600_000;
const NHL_FILE_TTL = 30 * 60_000;
let nhlKey: { pk: string; at: number } | null = null;
const nhlFiles = new Map<string, { mp4: string | null; at: number }>();

async function nhlPolicyKey(): Promise<string | null> {
  if (nhlKey && Date.now() - nhlKey.at < NHL_KEY_TTL) return nhlKey.pk;
  const cfg = await getJson(NHL_PLAYER.replace(/index\.html$/, "config.json"));
  const pk = cfg?.video_cloud?.policy_key;
  if (typeof pk !== "string") return null;
  nhlKey = { pk, at: Date.now() };
  return pk;
}

/**
 * Direct MP4s for NHL clip ids (id → url), so they play without the player's ad.
 * Best-effort: ids it can't resolve are left out (those keep the embed).
 */
export async function nhlClipFiles(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const want = [...new Set(ids)].filter((id) => {
    const hit = nhlFiles.get(id);
    if (hit && Date.now() - hit.at < NHL_FILE_TTL) {
      if (hit.mp4) out.set(id, hit.mp4);
      return false;
    }
    return true;
  });
  if (!want.length) return out;
  const pk = await nhlPolicyKey().catch(() => null);
  if (!pk) return out;
  await Promise.all(
    want.map(async (id) => {
      try {
        const r = await fetch(`https://edge.api.brightcove.com/playback/v1/accounts/${NHL_ACCOUNT}/videos/${id}`, {
          headers: { Accept: `application/json;pk=${pk}` },
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        });
        if (!r.ok) return;
        const v = await r.json();
        // The 720p-or-smaller MP4 with the most pixels, over https.
        const mp4 =
          (v.sources ?? [])
            .filter((x: any) => x.container === "MP4" && /^https:/.test(x.src) && (x.width ?? 0) <= 1280)
            .sort((a: any, b: any) => (b.width ?? 0) - (a.width ?? 0))[0]?.src ?? null;
        nhlFiles.set(id, { mp4, at: Date.now() });
        if (mp4) out.set(id, mp4);
      } catch {
        // fall back to the embed
      }
    })
  );
  return out;
}

// --- entry points --------------------------------------------------------------------

/** Pure fetch: the game's short league clips (empty when the league has none / no match). */
export async function fetchLeagueClips(g: ClipGame): Promise<LeagueClip[]> {
  if (g.league === "MLB") return mlbClips(g);
  if (g.league === "NHL") return nhlClips(g);
  return [];
}

export const leagueHasClips = (league: string) =>
  league === "MLB" || league === "NHL" || (YOUTUBE_LEAGUES.includes(league) && youtubeEnabled());

/**
 * Fetch + store one game's clips. Best-effort: never throws, except `QuotaError`
 * when `throwOnQuota` is set (a backfill stops for the day instead of skipping on).
 */
export async function syncGameClips(gameId: number, opts: { throwOnQuota?: boolean } = {}): Promise<number> {
  try {
    const g = await prisma.game.findUnique({
      where: { id: gameId },
      select: {
        date: true,
        homeScore: true,
        awayScore: true,
        status: true,
        homeTeamId: true,
        awayTeamId: true,
        league: { select: { code: true } },
        homeTeam: { select: { nickname: true, location: true, abbreviation: true } },
        awayTeam: { select: { nickname: true, location: true, abbreviation: true } },
      },
    });
    if (!g || !leagueHasClips(g.league.code)) return 0;
    const date = g.date.toISOString().slice(0, 10);
    let clips: LeagueClip[];
    if (YOUTUBE_LEAGUES.includes(g.league.code)) {
      const [gp, ko] = await Promise.all([
        prisma.gamePlayer.findMany({ where: { gameId }, select: { teamId: true, player: { select: { name: true } } } }),
        // Just the kickoff time out of the stored ESPN summary (never the whole blob).
        prisma.$queryRaw<{ ko: string | null }[]>`
          select "detailsJson"->'summary'->'header'->'competitions'->0->>'date' as ko from "Game" where id = ${gameId}`,
      ]);
      clips = await youtubeClips({
        league: g.league.code,
        date,
        kickoff: ko[0]?.ko ?? null,
        home: g.homeTeam,
        away: g.awayTeam,
        players: {
          home: gp.filter((p) => p.teamId != null && p.teamId === g.homeTeamId).map((p) => p.player.name),
          away: gp.filter((p) => p.teamId != null && p.teamId === g.awayTeamId).map((p) => p.player.name),
        },
      });
    } else {
      clips = await fetchLeagueClips({
        league: g.league.code,
        date,
        homeNickname: g.homeTeam?.nickname ?? null,
        awayNickname: g.awayTeam?.nickname ?? null,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
      });
    }
    // Clips are posted during and for a day or two after the game: an empty answer
    // for a fresh game isn't stored, so the next sync tries again. Once that window
    // has passed, "none" is stored as an empty list so nobody searches again.
    const settled = Date.now() - g.date.getTime() > 4 * 86400_000;
    if (clips.length || settled)
      await prisma.game.update({
        where: { id: gameId },
        data: { clips: { v: 1, fetchedAt: new Date().toISOString(), clips } as unknown as object },
      });
    return clips.length;
  } catch (e) {
    if (e instanceof QuotaError && opts.throwOnQuota) throw e;
    return 0;
  }
}
