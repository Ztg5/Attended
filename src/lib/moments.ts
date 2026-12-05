/**
 * Game "moments": the small, human bits of an ESPN summary — the AP recap headline,
 * its photo, and the single play that swung the game most. Extracted ONCE (at log
 * time or by `npm run backfill:moments`) into `Game.moments`, so pages like Wrapped
 * never have to load the multi-MB `details_json` blob.
 *
 * Videos keep their ESPN expiry date; expired clips are never shown (`liveVideos`).
 */
import { prisma } from "./db";

export interface KeyPlay {
  text: string;
  when: string | null; // "Bot 9th", "Q4 0:03", "P3 3:09"
  homeScore: number | null; // score AFTER the play
  awayScore: number | null;
  /** Home win probability before/after (0–1), when ESPN has win probability. */
  homeWpBefore: number | null;
  homeWpAfter: number | null;
  /** Which side the play helped. */
  side: "home" | "away" | null;
  source: "winprob" | "decisive-score";
}

export interface GameMoments {
  v: 1;
  headline: string | null;
  description: string | null;
  image: { url: string; caption: string | null } | null;
  keyPlay: KeyPlay | null; // = plays[0], kept for older rows
  /** Up to 3 biggest plays, biggest first (absent on rows from before this field). */
  plays?: KeyPlay[];
  videos?: GameVideo[];
  /** ESPN's photo of the venue (absent on rows from before this field). */
  venueImage?: string | null;
}

export interface GameVideo {
  headline: string;
  url: string; // ESPN clip page
  thumbnail: string | null;
  duration: number | null; // seconds
  expires: string | null; // ISO; ESPN pulls the clip after this
}

/** How much the key play moved the needle (0–1), or null when it came from scoring. */
export function swing(k: KeyPlay): number | null {
  return k.homeWpBefore != null && k.homeWpAfter != null ? Math.abs(k.homeWpAfter - k.homeWpBefore) : null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function whenOf(p: any, league: string): string | null {
  const n = num(p?.period?.number);
  const clock = str(p?.clock?.displayValue);
  if (league === "MLB") {
    const half = str(p?.period?.type); // Top | Bottom
    return n ? `${half === "Bottom" ? "Bot" : half ?? ""} ${ordinal(n)}`.trim() : null;
  }
  if (!n) return null;
  if (league === "NHL") {
    // ESPN's NHL clock counts time ELAPSED in the period ("16:51" = 3:09 left).
    const per = n > 3 ? "OT" : `${ordinal(n)} period`;
    return clock ? `${clock} into ${per === "OT" ? "OT" : `the ${per}`}` : per;
  }
  const per =
    league === "NHL" ? (n > 3 ? "OT" : `P${n}`) : n > 4 ? (n === 5 ? "OT" : `${n - 4}OT`) : `Q${n}`;
  return clock ? `${per} ${clock}` : per;
}

/** All plays in one list — NFL nests them inside drives. */
function allPlays(s: any): any[] {
  if (Array.isArray(s?.plays) && s.plays.length) return s.plays;
  const drives = s?.drives?.previous;
  if (Array.isArray(drives)) return drives.flatMap((d: any) => (Array.isArray(d?.plays) ? d.plays : []));
  return [];
}

function cleanText(t: string) {
  let x = t.replace(/\s+/g, " ");
  // A replay reversal narrates the overturned play first — keep only what stood.
  const rev = x.search(/REVERSED\./);
  if (rev > -1) x = x.slice(rev + "REVERSED.".length);
  x = x
    .replace(/^\(\d+:\d+\)\s*/, "") // leading "(8:43)" clock tag
    .replace(/\((Punt|Field Goal|Kick) formation\)\s*/gi, "")
    .replace(/\s*\(.*?(Shotgun|No Huddle).*?\)\s*/gi, " ")
    .replace(/,?\s*Center-\S+,\s*Holder-\S+/g, ".") // NFL kick crew
    .replace(/\s*\[[^\]]*\]/g, "") // [D.Harmon] credit brackets
    .replace(/[\w.'-]+ reported in as eligible\.\s*/g, "")
    .replace(/\s*[A-Z]{2,3}-[\w.'-]+ was injured during the play\./g, "")
    .replace(/\s*The fumble was assisted by replay\./i, "")
    .replace(/(?<=[a-z]{2}|[A-Z]{3}|\d)\.(?=[A-Z])/g, ". ") // "TOUCHDOWN.The" → "TOUCHDOWN. The"
    .replace(/\.\.+/g, ".")
    .replace(/\s+([.,])/g, "$1")
    .trim();
  // Long play-by-play (penalty lists) → keep whole sentences up to ~160 chars.
  if (x.length > 160) {
    const cut = x.lastIndexOf(". ", 160);
    x = cut > 40 ? x.slice(0, cut + 1) : x.slice(0, 157).trimEnd() + "…";
  }
  return x;
}

const PLAYS_PER_GAME = 3;

/** The biggest win-probability swings in a game, biggest first. */
function fromWinProb(s: any, league: string): KeyPlay[] {
  const wp: any[] = Array.isArray(s?.winprobability) ? s.winprobability : [];
  if (wp.length < 2) return [];
  const plays = new Map<string, any>();
  for (const p of allPlays(s)) if (p?.id != null) plays.set(String(p.id), p);

  const swings: { p: any; before: number; after: number }[] = [];
  for (let i = 1; i < wp.length; i++) {
    const before = num(wp[i - 1]?.homeWinPercentage);
    const after = num(wp[i]?.homeWinPercentage);
    if (before == null || after == null || Math.abs(after - before) < 0.05) continue;
    const p = plays.get(String(wp[i]?.playId));
    const text = str(p?.text);
    // Skip bookkeeping rows ("End of 4th Quarter") — they move nothing real.
    if (!p || !text || /^(end|start) of|^(top|bottom) of the|timeout/i.test(text)) continue;
    swings.push({ p, before, after });
  }
  swings.sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));
  const seen = new Set<string>();
  const out: KeyPlay[] = [];
  for (const w of swings) {
    const text = cleanText(w.p.text);
    if (seen.has(text)) continue; // ESPN sometimes repeats a play row
    seen.add(text);
    out.push({
      text,
      when: whenOf(w.p, league),
      homeScore: num(w.p.homeScore),
      awayScore: num(w.p.awayScore),
      homeWpBefore: w.before,
      homeWpAfter: w.after,
      side: w.after > w.before ? "home" : "away",
      source: "winprob",
    });
    if (out.length === PLAYS_PER_GAME) break;
  }
  return out;
}

/**
 * No win probability (e.g. NHL): the score that put the winner ahead for good first,
 * then other lead-changing / tying scores, latest first.
 */
function fromScoring(s: any, league: string, homeEspnId: string | null): KeyPlay[] {
  let scoring: any[] = Array.isArray(s?.scoringPlays) ? s.scoringPlays : [];
  if (!scoring.length) scoring = allPlays(s).filter((p) => p?.scoringPlay);
  if (!scoring.length) return [];
  const last = scoring[scoring.length - 1];
  const fh = num(last.homeScore);
  const fa = num(last.awayScore);
  if (fh == null || fa == null || fh === fa) return [];
  const homeWon = fh > fa;

  // Walk back to the last moment the eventual winner was NOT ahead; the next score is it.
  let decisive = 0;
  for (let i = 0; i < scoring.length; i++) {
    const h = num(scoring[i].homeScore) ?? 0;
    const a = num(scoring[i].awayScore) ?? 0;
    if (!(homeWon ? h > a : a > h)) decisive = Math.min(i + 1, scoring.length - 1);
  }
  // Other big scores: ones that tied it or flipped the lead.
  const pivotal: number[] = [];
  for (let i = scoring.length - 1; i >= 0; i--) {
    if (i === decisive) continue;
    const h = num(scoring[i].homeScore) ?? 0;
    const a = num(scoring[i].awayScore) ?? 0;
    const ph = i ? num(scoring[i - 1].homeScore) ?? 0 : 0;
    const pa = i ? num(scoring[i - 1].awayScore) ?? 0 : 0;
    const tied = h === a;
    const flipped = Math.sign(h - a) !== Math.sign(ph - pa) && h !== a;
    if (tied || flipped) pivotal.push(i);
  }
  const out: KeyPlay[] = [];
  for (const i of [decisive, ...pivotal]) {
    const p = scoring[i];
    const text = str(p?.text);
    if (!text) continue;
    const teamId = p?.team?.id != null ? String(p.team.id) : null;
    out.push({
      text: cleanText(text),
      when: whenOf(p, league),
      homeScore: num(p.homeScore),
      awayScore: num(p.awayScore),
      homeWpBefore: null,
      homeWpAfter: null,
      side: teamId && homeEspnId ? (teamId === homeEspnId ? "home" : "away") : homeWon ? "home" : "away",
      source: "decisive-score",
    });
    if (out.length === PLAYS_PER_GAME) break;
  }
  return out;
}

/**
 * ESPN highlight clips, with their licensing expiry. Only ESPN's own clip page is
 * stored (never the raw file): once a clip expires ESPN pulls the page, and we stop
 * offering playback (see `liveVideos`). The clip's still image stays usable as a photo.
 */
function videosOf(s: any): GameVideo[] {
  const vids: any[] = Array.isArray(s?.videos) ? s.videos : [];
  const out: GameVideo[] = [];
  for (const v of vids) {
    const url = str(v?.links?.web?.href);
    const headline = str(v?.headline);
    if (!url || !headline) continue;
    out.push({
      headline,
      url,
      thumbnail: str(v?.thumbnail),
      duration: num(v?.duration),
      expires: str(v?.timeRestrictions?.expirationDate),
    });
    if (out.length === 8) break; // stills are useful even after the clip expires
  }
  return out;
}

/** Clips still within ESPN's licensing window right now. */
export function liveVideos(m: GameMoments | null | undefined, now = Date.now()): GameVideo[] {
  return (m?.videos ?? []).filter((v) => !v.expires || Date.parse(v.expires) > now);
}

/** Pure: summary JSON → moments. Never throws; missing pieces come back null. */
export function extractMoments(summary: unknown, league: string): GameMoments | null {
  const s: any = summary;
  if (!s || typeof s !== "object") return null;
  try {
    const art = s.article ?? {};
    const img = Array.isArray(art.images) ? art.images.find((i: any) => str(i?.url)) : null;
    const homeEspnId =
      s.header?.competitions?.[0]?.competitors?.find((c: any) => c?.homeAway === "home")?.id ?? null;
    const wp = fromWinProb(s, league);
    const plays = wp.length ? wp : fromScoring(s, league, homeEspnId ? String(homeEspnId) : null);
    const m: GameMoments = {
      v: 1,
      headline: str(art.headline),
      description: str(art.description)?.replace(/^—\s*/, "") ?? null,
      image: img ? { url: img.url, caption: str(img.caption) } : null,
      keyPlay: plays[0] ?? null,
      plays,
      videos: videosOf(s),
      venueImage: str(s.gameInfo?.venue?.images?.[0]?.href),
    };
    return m.headline || m.image || m.keyPlay ? m : null;
  } catch {
    return null;
  }
}

/** Extract + persist one game's moments. Best-effort: failures leave the column as-is. */
export async function syncGameMoments(gameId: number, league: string, summary: unknown) {
  const m = extractMoments(summary, league);
  if (!m) return null;
  await prisma.game.update({ where: { id: gameId }, data: { moments: m as object } });
  return m;
}
