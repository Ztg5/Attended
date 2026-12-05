/**
 * NFL / NBA highlight clips from the teams' own official YouTube channels (the
 * leagues have no public clip API like MLB's / NHL's). The ONLY place that talks to
 * the YouTube Data API. Server-only: the key never reaches the browser.
 *
 * Per game, each team's channel is searched for short uploads in the hours after the
 * game ("Josh Allen finds Dalton Kincaid for the TD"), filtered to embeddable plays
 * from THIS game (they name the opponent or a player who played in it; press
 * conferences, previews and the like are dropped). Videos play in YouTube's own
 * embedded player — we never touch the files.
 *
 * Quota: the free tier is 10,000 units/day. A channel search costs 100, so a game is
 * ~200. When the day's quota runs out, `QuotaError` is thrown so a backfill can stop
 * and pick up tomorrow; nothing is stored for that game.
 */
import type { LeagueClip } from "./league-clips";

/** Official team channels, by league + team nickname. */
const CHANNELS: Record<string, Record<string, string>> = {
  NFL: {
    Cardinals: "UCzNfiKcvNjLHljohEkO83Rg",
    Falcons: "UCzjCfV3LHyarKbdb-2ScGZg",
    Ravens: "UCbpj2JAUMb8G_oQQFPeGrhg",
    Bills: "UCcEvCxUe2Sm5W6MliEUv0vg",
    Panthers: "UC6vl4XAyO5mZLczhFC8MgpA",
    Bears: "UCP0Cdc6moLMyDJiO0s-yhbQ",
    Bengals: "UCnQUpSnJ39KsjZKbT0CprHQ",
    Browns: "UCQQQO7Kdo0cu9iEb19qOoYA",
    Cowboys: "UCC0BPKJxAyxjQoRTYbpW0FQ",
    Broncos: "UCDGdBexlDZA8T7hnweWWyow",
    Lions: "UCv5J06V-ESk5_1uriG65f3w",
    Packers: "UCJtI-l6La0zniodFtSHYrBg",
    Texans: "UCa_FcpOBe8G6VAR18RYS-aA",
    Colts: "UCyYn26HPC4HIedifGnNbjBw",
    Jaguars: "UCsGacW6z0GedR-Wv45SBRZg",
    Chiefs: "UC-hXefb6XBFSubWz6Ezf_lA",
    Raiders: "UC1es5fp8FEK1L0EgHjCvmtQ",
    Chargers: "UCUyz_gEY_N-KBU4zjt2s-uQ",
    Rams: "UCyJ6yZdVUkBvt2vl4R03jcA",
    Dolphins: "UCHUSfEzpSRkUUsRkk_aJwDw",
    Vikings: "UCcsw_KrB_wg5lQ5nXWR_LFA",
    Patriots: "UCMm_V8YjmnZRhToXIqDYDuw",
    Saints: "UCwuddf1JrodMlc5fYpVlrQA",
    Giants: "UCk2FqoG8dN5EAz5WU3A0D7A",
    Jets: "UCROj9vBjc4ZW3AL4cd_BjHg",
    Eagles: "UCaogx6OHpsGg0zuGRKsjbtQ",
    Steelers: "UChaRXjMDs4ppKfnTPE6Z89w",
    "49ers": "UCeIOarQkwmGhimim9cDUTng",
    Seahawks: "UCzkFCRiMcOBeef8xcaqipmw",
    Buccaneers: "UC0Wwu7r1ybaaR09ANhudTzA",
    Titans: "UCHBsqVkFraWvtNd1w0Qx4_g",
    Commanders: "UC2a0ENbCZqIO5C1fWXGXZXA",
  },
  NBA: {
    Hawks: "UCpfcwELvR1wtcRJ0UxNXHYw",
    Celtics: "UCMfT9dr6xC_RIWoA9hI0meQ",
    Nets: "UCTenKHt0h3VjdMvRWP6Lbvw",
    Hornets: "UCPhFI5lIFnSggz7HgY9UuuQ",
    Bulls: "UCvZi1jVVZ2yq0k5kkjzmuGw",
    Cavaliers: "UCOdS-I1sYkKWhtTjMUWP_TA",
    Mavericks: "UCZywaCS_y9YOSSAC9z3dIeg",
    Nuggets: "UCl8hzdP5wVlhuzNG3WCJa1w",
    Pistons: "UCtcSBo9EzOtXHxiPhU6RN8A",
    Warriors: "UCeYc_OjHs3QNxIjti2whKzg",
    Rockets: "UCVD7l69MVGFq_wzQvbk9HbQ",
    Pacers: "UCUQDCnAwU-35cOo8WCzg6zA",
    Clippers: "UCoK6pw3iIVF9WAWnQd3hj-g",
    Lakers: "UC8CSt-oVqy8pUAoKSApTxQw",
    Grizzlies: "UCCK5EpWKYrAmILfaZThCV-Q",
    Heat: "UC8bZbiKoPNRi3taABIaFeBw",
    Bucks: "UCRZDEVva3Z8h_Q0VetTgDUA",
    Timberwolves: "UCXWDN5NKVFgnPt25CMh98Cg",
    Pelicans: "UCHvG7tf62PwI04ZRfoptRSw",
    Knicks: "UC0hb8f0OXHEzDrJDUq-YVVw",
    Thunder: "UCpXdQhy6kb5CTD8hKlmOL3w",
    Magic: "UCxHFH-yfbhUrsWY4prPx3oQ",
    "76ers": "UC5qJUyng_ezl0TVjVJFqtfQ",
    Suns: "UCLxlWVVHz2a8SdCfxzVXzQw",
    "Trail Blazers": "UCXk66yyzXo7-2M1BMqLhltQ",
    Kings: "UCSgFigczGdNMilV1K23JgUQ",
    Spurs: "UCEZHE-0CoHqeL1LGFa2EmQw",
    Raptors: "UCYBFE432C2AmNRDGEXE4uVg",
    Jazz: "UCv9iSdeI9IzWfV8yTDsMYWA",
    Wizards: "UChvzoBPvORuNGtHTMzjUsIQ",
  },
};

export const YOUTUBE_LEAGUES = Object.keys(CHANNELS);

/**
 * The leagues' own channels post Shorts of plays from every game. Before teams
 * posted their own in-game Shorts (≈2025 and earlier for some), and for away games
 * (where only the home channel is about the game), these fill in — kept only when
 * they name a player from that team's side of the box score (by full name).
 *
 * The NFL's own clips refuse to play off YouTube (player error 150), and so does NFL
 * Films footage in team uploads ("Every Dalton Kincaid Catch…"). They're still kept:
 * Wrapped shows them as stills that open on YouTube (`playsOnYouTubeOnly`).
 */
const LEAGUE_CHANNELS: Record<string, string> = {
  NFL: "UCDVYQ4Zhbm3S2dlz7P1GBDg",
  NBA: "UCWJ2lWNubArHWmf3FIHbfcQ",
};
/** NFL footage that won't play embedded: the league's channel, or a team's cut of it. */
export const playsOnYouTubeOnly = (league: string, c: { credit?: string | null; headline: string }) =>
  league === "NFL" && (c.credit === "NFL" || BEST_PLAYS.test(c.headline));
const MAX_PER_TEAM_FROM_LEAGUE = 8;
export const youtubeEnabled = () => !!process.env.YOUTUBE_API_KEY;

/** The day's YouTube quota is spent; try again tomorrow. */
export class QuotaError extends Error {}

let units = 0;
/** Quota units this process has spent (search = 100, videos.list = 1). */
export const youtubeUnitsUsed = () => units;

async function yt(path: string, params: Record<string, string>, cost: number): Promise<any | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;
  const qs = new URLSearchParams({ ...params, key });
  units += cost;
  try {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${qs}`, { cache: "no-store" });
    if (r.ok) return await r.json();
    const body: any = await r.json().catch(() => null);
    const reason = body?.error?.errors?.[0]?.reason;
    if (r.status === 429 || (r.status === 403 && /quota|dailyLimit|rateLimit/i.test(reason ?? "")))
      throw new QuotaError(reason ?? String(r.status));
    return null;
  } catch (e) {
    if (e instanceof QuotaError) throw e;
    return null;
  }
}

// --- a channel's uploads, by paging its uploads playlist ---------------------------
// 1 unit per 50 videos, and not under the search API's tight daily cap. Pages are
// kept per channel for the life of the process, so a backfill walks each channel's
// history once, whatever the number of games.

type Upload = { id: string; at: string };
const uploads = new Map<string, { items: Upload[]; next: string | null; done: boolean }>();
/** Pages one request may walk back per channel before falling back to search. */
let pageBudget = 30;
/** Backfills: walk as far back as needed (each channel is paged only once anyway). */
export function youtubeDeepPaging() {
  pageBudget = Infinity;
}

/** Uploads published in [start, end), or null when that's further back than the page budget. */
async function uploadsBetween(channel: string, start: Date, end: Date): Promise<string[] | null> {
  let c = uploads.get(channel);
  if (!c) uploads.set(channel, (c = { items: [], next: null, done: false }));
  const oldest = () => c!.items[c!.items.length - 1]?.at;
  let pages = 0;
  while (!c.done && !(oldest() && new Date(oldest()!) < start)) {
    if (pages++ >= pageBudget) return null;
    const r = await yt(
      "playlistItems",
      {
        part: "contentDetails",
        playlistId: `UU${channel.slice(2)}`, // a channel's uploads playlist
        maxResults: "50",
        ...(c.next ? { pageToken: c.next } : {}),
      },
      1
    );
    if (!r) throw new Error("YouTube uploads lookup failed");
    for (const it of r.items ?? []) {
      const id = it.contentDetails?.videoId;
      const at = it.contentDetails?.videoPublishedAt;
      if (id && at) c.items.push({ id, at });
    }
    c.next = r.nextPageToken ?? null;
    c.done = !c.next;
  }
  return c.items.filter((u) => new Date(u.at) >= start && new Date(u.at) < end).map((u) => u.id);
}

/** "PT1M5S" → 65 */
function isoSeconds(d: string | undefined): number | null {
  const m = d?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const [, dd, h, mi, s] = m.map((x) => Number(x ?? 0));
  return ((dd * 24 + h) * 60 + mi) * 60 + s;
}

/** Shorts are vertical; YouTube serves /shorts/{id} only for them (others redirect). */
async function isShort(id: string): Promise<boolean> {
  try {
    const r = await fetch(`https://www.youtube.com/shorts/${id}`, { method: "HEAD", redirect: "manual", cache: "no-store" });
    return r.status === 200;
  } catch {
    return false;
  }
}

export interface YtTeam {
  nickname: string;
  location: string | null;
  abbreviation: string;
}
export interface YtGame {
  league: string;
  date: string; // YYYY-MM-DD, local scoreboard date
  /** Kickoff / tip-off (ISO), from ESPN. Null → assume an afternoon start. */
  kickoff: string | null;
  home: YtTeam | null;
  away: YtTeam | null;
  /** Box-score players (full names) for each side. */
  players: { home: string[]; away: string[] };
}

const MAX_SECONDS = 90;
const MAX_REEL_SECONDS = 130;
// "Every Dalton Kincaid Catch From 101-Yard Game", "Best Runs From James Cook's …"
const BEST_PLAYS =
  /\b(best|top) (plays|runs|catches|grabs|moments|throws|buckets|blocks|dunks)\b|\bevery\b.{0,40}\b(catch|touchdown|td|run|sack|bucket|three|dunk)/i;
const MAX_PER_TEAM = 12;
const HOUR = 3600_000;
// Not a play from the game: talk, previews, behind-the-scenes, business.
export const NOT_A_PLAY =
  /press conference|presser|post-?game|pre-?game|media availability|speaks to|talks|addresses|interview|podcast|practice|preview|keys to|prediction|inactives|injur|reacts?\b|reaction|live:|livestream|full game|extended highlights|game recap|hype|trailer|ticket|giveaway|community|uniform|schedule|draft|contract|\bsigns?\b|mic'?d|speech|arrivals?|walk-?in|warm-?ups?|tunnel|fit check|ootd|cooking|anthem|halftime show|performance|tailgate|fans react|sit down|1-on-1|one-on-one|q&a|mailbag|film room|breakdown|all-?access|mini movie|behind the scenes|unfiltered|sights and sounds|sounds of|radio booth|wedding|ready for|game ?day|\blet'?s go\b|locker room|halftime|taking the field|takes the field|intros?\b|introductions|feature|dreams/i;
// After the game, only clips that are plainly plays (features name players too).
export const PLAY_WORD =
  /touchdown|\bTD\b|pick|\bINT\b|intercept|sack|catch|grab|run|kick|field goal|\bFG\b|win|walk-?off|dunk|slam|three|\b3\b|block|steal|buzzer|layup|jumper|alley|score|strip|fumble|return|highlights?|plays/i;
// Surnames that are everyday words ("Black Friday", "Love") count only as full names.
const WORD_SURNAMES = new Set(
  "black white brown green gray grey love hill young king rice price bell banks long strong hunt wise little small moody sweat fields woods waters rivers ward booth hope grant hardy gay bush cash rich power powers best sharp swift stills winter summers knight bishop page pope cross west north".split(" ")
);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * A name as a whole word. Case-sensitive (so "Love" doesn't match "love"), but an
 * all-caps title ("TYLER BASS FOR THE WIN") matches too.
 */
const hasName = (title: string, name: string) =>
  [name, name.toUpperCase()].some((n) => new RegExp(`(^|[^A-Za-z])${escapeRe(n)}([^A-Za-z]|$)`).test(title));

/** "Josh Allen" → ["Josh Allen", "Allen"]; surnames under 4 letters are too ambiguous. */
function nameForms(full: string): string[] {
  const parts = full.replace(/\s+(Jr|Sr|II|III|IV)\.?$/i, "").trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "";
  const surname = last.length >= 4 && parts.length > 1 && !WORD_SURNAMES.has(last.toLowerCase());
  return surname ? [full, parts.join(" "), last] : [full, parts.join(" ")];
}

function cleanTitle(t: string): string {
  return t
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/#\w+/g, "")
    .replace(/\s*📺.*$/u, "") // "📺: Prime Video"
    // Trailing channel tags: "… | Buffalo Bills", "… | NFL Week 12".
    .replace(/\s*[|]\s*[^|]{1,40}$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

async function teamClips(g: YtGame, side: "home" | "away", fromLeague = false): Promise<LeagueClip[]> {
  const team = g[side];
  const opp = g[side === "home" ? "away" : "home"];
  const channel = team ? (fromLeague ? LEAGUE_CHANNELS[g.league] : CHANNELS[g.league]?.[team.nickname]) : null;
  if (!team || !channel) return [];

  // During the game, a team's short uploads ARE the plays ("OUR BALL.", "TYLER BASS
  // FOR THE WIN!!!"), whatever the title says. After it, keep only clips that name
  // the opponent or one of today's players — NFL teams post for a couple of days,
  // NBA teams may be playing again the next night.
  const ko = g.kickoff ? new Date(g.kickoff) : new Date(`${g.date}T18:00:00Z`);
  const liveEnd = new Date(ko.getTime() + (g.league === "NFL" ? 4.25 : 3) * HOUR);
  const end = new Date(ko.getTime() + (g.league === "NFL" ? 60 : 20) * HOUR);
  const start = new Date(ko.getTime() + 10 * 60_000);
  let ids = await uploadsBetween(channel, start, end);
  if (ids == null) {
    // Too far back to page to on a live request: one search (100 units, capped daily).
    const search = await yt(
      "search",
      {
        part: "id",
        channelId: channel,
        type: "video",
        order: "date",
        maxResults: "50",
        publishedAfter: start.toISOString(),
        publishedBefore: end.toISOString(),
      },
      100
    );
    // A failed call is not "no clips": throw, so nothing is stored and the game is retried.
    if (!search) throw new Error("YouTube search failed");
    ids = (search.items ?? []).map((i: any) => i.id?.videoId).filter(Boolean) as string[];
  }
  if (!ids.length) return [];
  const items: any[] = [];
  for (let k = 0; k < ids.length; k += 50) {
    const vids = await yt("videos", { part: "snippet,contentDetails,status", id: ids.slice(k, k + 50).join(","), maxResults: "50" }, 1);
    if (!vids) throw new Error("YouTube videos lookup failed");
    items.push(...(vids.items ?? []));
  }

  const oppNames = [opp?.nickname, opp?.location, opp?.abbreviation].filter((x): x is string => !!x && x.length >= 2);
  const out: (LeagueClip & { at: string })[] = [];
  for (const v of items) {
    const title: string = v.snippet?.title ?? "";
    const at: string = v.snippet?.publishedAt ?? "";
    const seconds = isoSeconds(v.contentDetails?.duration);
    if (v.status?.embeddable === false || v.status?.privacyStatus !== "public") continue;
    if (v.snippet?.liveBroadcastContent && v.snippet.liveBroadcastContent !== "none") continue;
    if (NOT_A_PLAY.test(title)) continue;
    // League channels post every game at once: a shared surname ("Williams") isn't
    // enough there, only a full name.
    const players = [
      ...new Set(g.players[side].filter((p) => (fromLeague ? nameForms(p).slice(0, 2) : nameForms(p)).some((n) => hasName(title, n)))),
    ];
    // Before in-game Shorts (≈2023) the shortest thing teams posted was one player's
    // "Best Plays" cut — allowed a little longer.
    const reel = players.length > 0 && BEST_PLAYS.test(title);
    if (seconds == null || seconds < 4 || seconds > (reel ? MAX_REEL_SECONDS : MAX_SECONDS)) continue;
    const live = new Date(at) <= liveEnd;
    if (fromLeague) {
      // The league posts every game at once: only clips naming one of this side's players.
      if (!players.length || !PLAY_WORD.test(title)) continue;
      // …and not about anyone else: another team ("…for a Saints' INT" from the game
      // in the same window, the opponent's "Browns' TD"), or a player on the other side
      // (a shared surname is how the wrong game sneaks in).
      if (Object.keys(CHANNELS[g.league] ?? {}).some((n) => n !== team.nickname && hasName(title, n))) continue;
      const other = g.players[side === "home" ? "away" : "home"];
      if (other.some((p) => nameForms(p).some((n) => hasName(title, n)))) continue;
      // The opponent doing it to us: "Philly forces a fumble vs. Josh Allen!"
      if (oppNames.some((n) => hasName(title, n)) || /^(philly|kc|nola|the [a-z]+ defense)\b/i.test(title)) continue;
      if (players.some((p) => nameForms(p).some((n) => new RegExp(`\\b(vs\\.?|on|against)\\s+${escapeRe(n)}`, "i").test(title)))) continue;
    } else if (!live && !(PLAY_WORD.test(title) && (players.length || oppNames.some((n) => hasName(title, n))))) continue;
    const th = v.snippet?.thumbnails ?? {};
    out.push({
      source: "youtube",
      id: v.id,
      headline: cleanTitle(title) || `${team.nickname} highlight`,
      seconds,
      thumbnail: (th.maxres ?? th.high ?? th.medium ?? th.default)?.url ?? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      mp4: null,
      hls: null,
      embed: `https://www.youtube-nocookie.com/embed/${v.id}`,
      page: `https://www.youtube.com/watch?v=${v.id}`,
      players,
      side,
      credit: v.snippet?.channelTitle ?? null,
      at,
    });
  }
  // Keep plays that name a player over the rest when trimming; show them in the
  // order they were posted (≈ the order they happened).
  out.sort((a, b) => a.at.localeCompare(b.at));
  const keep = new Set(
    [...out.filter((c) => c.players.length), ...out.filter((c) => !c.players.length)]
      .slice(0, fromLeague ? MAX_PER_TEAM_FROM_LEAGUE : MAX_PER_TEAM)
      .map((c) => c.id)
  );
  const picked = out.filter((c) => keep.has(c.id));
  const vertical = new Map(await Promise.all(picked.map(async (c) => [c.id, await isShort(c.id)] as const)));
  return picked.map(({ at: _at, ...c }) =>
    vertical.get(c.id) ? { ...c, vertical: true, page: `https://www.youtube.com/shorts/${c.id}` } : { ...c, vertical: false }
  );
}

/** Both teams' clips for one game. Throws `QuotaError` when the day's quota is spent. */
export async function youtubeClips(g: YtGame): Promise<LeagueClip[]> {
  if (!youtubeEnabled() || !CHANNELS[g.league]) return [];
  const out: LeagueClip[] = [];
  for (const side of ["home", "away"] as const) out.push(...(await teamClips(g, side)));
  for (const side of ["home", "away"] as const) out.push(...(await teamClips(g, side, true)));
  // A league clip can name players from both sides: keep it once.
  const seen = new Set<string>();
  return out.filter((c) => !seen.has(c.id) && !!seen.add(c.id));
}
