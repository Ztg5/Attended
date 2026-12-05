import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { WrappedClip, WrappedData, WrappedPhoto } from "@/lib/wrapped";
import { liveVideos } from "@/lib/moments";
import type { GameLite, TeamLite } from "@/lib/stats";
import { TeamLogo } from "@/components/TeamLogo";
import { GameLine } from "@/components/GameLine";
import { PlayerHeadshot } from "@/components/PlayerHeadshot";
import { WrappedStory, type StorySlide } from "./WrappedStory";
import { FrontPageCarousel } from "./FrontPageCarousel";
import { HeroPhoto, VideoTiles, WatchButton, type MediaItem } from "./Media";
import { ClipReels, type ReelItem } from "./ClipReels";
import { RoadTripMap } from "./RoadTripMap";
import { CountUp } from "./CountUp";
import { ShareWrapped } from "./ShareWrapped";

/**
 * The Wrapped slides, shared by the owner's /wrapped and the public share view
 * /s/<token>/wrapped. `Voice` switches the copy between second person (yours) and
 * third person (someone else's), and strips anything a visitor shouldn't get:
 * links into the signed-in app and the stadium buddy (another user's identity).
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface Voice {
  shared: boolean;
  /** "@ztg5" */
  handle: string;
  displayName: string;
  shareToken: string | null;
  you: string;
  You: string;
  your: string;
  Your: string;
  their: string;
  Their: string;
  were: string;
}

export function voiceFor(opts: { shared: boolean; username: string | null; name: string | null; shareToken: string | null }): Voice {
  const handle = opts.username ? `@${opts.username}` : (opts.name ?? "A fan");
  const base = { shared: opts.shared, handle, displayName: opts.name ?? handle, shareToken: opts.shareToken };
  return opts.shared
    ? { ...base, you: handle, You: handle, your: `${handle}\u2019s`, Your: `${handle}\u2019s`, their: "their", Their: "Their", were: "was" }
    : { ...base, you: "you", You: "You", your: "your", Your: "Your", their: "your", Their: "Your", were: "were" };
}

function MaybeLink({ href, className, style, children }: { href: string | null; className: string; style: CSSProperties; children: ReactNode }) {
  return href ? (
    <Link href={href} className={className} style={style}>
      {children}
    </Link>
  ) : (
    <div className={className.replace(/ ?transition-colors hover:\S+/g, "")} style={style}>
      {children}
    </div>
  );
}

/** The dark show page: the story stage plus the year switcher. */
export function WrappedShow({
  w,
  v,
  years,
  yearHref,
  closeHref,
}: {
  w: WrappedData;
  v: Voice;
  years: number[];
  yearHref: (y: number) => string;
  closeHref: string;
}) {
  return (
    // The whole page goes dark for the show: the stage is the only lit thing.
    <main className="min-h-[100svh] bg-[oklch(0.12_0.015_258)] sm:py-8">
      <WrappedStory key={w.year} slides={buildSlides(w, v)} year={w.year} closeHref={closeHref} />
      {years.length > 1 && (
        <nav className="flex flex-wrap justify-center gap-1.5 px-4 py-5 text-sm" aria-label="Year">
          {years.map((y) => (
            <Link
              key={y}
              href={yearHref(y)}
              aria-current={y === w.year ? "page" : undefined}
              className={`tnum rounded-md px-2.5 py-1 transition-colors ${
                y === w.year
                  ? "bg-[oklch(0.97_0.006_255)] text-[oklch(0.17_0.02_258)]"
                  : "text-[oklch(0.97_0.006_255/0.62)] hover:bg-[oklch(1_0_0/0.08)] hover:text-[oklch(0.97_0.006_255)]"
              }`}
            >
              {y}
            </Link>
          ))}
        </nav>
      )}
    </main>
  );
}

// --- helpers -----------------------------------------------------------------------

const rec = (r: { wins: number; losses: number; ties: number }) =>
  r.ties ? `${r.wins}–${r.losses}–${r.ties}` : `${r.wins}–${r.losses}`;
const fmtDate = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const plural = (n: number, s: string, p = s + "s") => `${n} ${n === 1 ? s : p}`;
const margin = (g: GameLite) => Math.abs((g.homeScore ?? 0) - (g.awayScore ?? 0));
const at = (i: number) => ({ "--i": i }) as CSSProperties;

/** sRGB relative luminance of a 6-digit hex. */
function luminance(hex: string) {
  const c = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const validHex = (h: string | null | undefined) => (h && /^[0-9a-f]{6}$/i.test(h) ? h : null);

/** Team stage colours: the team's primary, with whichever ink (white / near-black) contrasts more. */
function teamStage(t: TeamLite): { teamBg: string; teamInk: string } {
  const hex = validHex(t.primaryColor) ?? "1f2a44";
  const L = luminance(hex);
  const onWhite = 1.05 / (L + 0.05);
  const onDark = (L + 0.05) / 0.0625; // ink ≈ L 0.0125
  return { teamBg: `#${hex}`, teamInk: onWhite >= onDark ? "oklch(0.99 0.004 255)" : "oklch(0.18 0.02 258)" };
}

/** A team colour that reads as a bar on the dark stage: primary, else secondary if the primary is near-black. */
function barColor(t: TeamLite | null) {
  const p = validHex(t?.primaryColor);
  const s = validHex(t?.secondaryColor);
  if (p && luminance(p) > 0.09) return `#${p}`;
  if (s && luminance(s) > 0.09) return `#${s}`;
  return "oklch(0.97 0.006 255)";
}

/** ESPN's AP recap for a game (where the front-page headline comes from). */
const ESPN_PATH: Record<string, string> = { NFL: "nfl", NBA: "nba", MLB: "mlb", NHL: "nhl", WNBA: "wnba" };
const recapUrl = (g: GameLite) =>
  g.espnEventId && ESPN_PATH[g.leagueCode] ? `https://www.espn.com/${ESPN_PATH[g.leagueCode]}/recap?gameId=${g.espnEventId}` : null;

/** Server photo → plain data for the client viewer. */
const media = (p: WrappedPhoto | null): MediaItem | null =>
  p
    ? {
        src: p.src,
        caption: p.caption,
        date: fmtDate(p.date),
        video: p.video ? { url: p.video.url, headline: p.video.headline } : null,
        duration: p.video?.duration ?? null,
      }
    : null;

/** A league clip as a viewer item (plays in the full-screen viewer). */
const clipMedia = (c: WrappedClip): MediaItem => ({
  src: c.thumbnail,
  caption: c.headline,
  date: fmtDate(c.date),
  video: null,
  clip: { mp4: c.mp4, hls: c.hls, embed: c.embed, page: c.page, credit: c.credit, vertical: c.vertical, external: c.external },
  duration: c.seconds,
});
/** A clip that can loop silently behind a slide: a file, or a YouTube clip. */
const loopable = (c: WrappedClip | null | undefined) =>
  !!c && !c.external && !!(c.mp4 || c.hls || c.source === "youtube");

// --- type primitives ---------------------------------------------------------------

/** The slide's opener — sentence case, the beat writer setting up the number. */
function Kicker({ children, i = 0 }: { children: ReactNode; i?: number }) {
  return (
    <p className="rv text-[1.0625rem] font-semibold leading-snug tracking-tight text-muted" style={at(i)}>
      {children}
    </p>
  );
}
/** A headline figure: mono, huge, rising out of a baseline mask. */
function Figure({ children, size = "text-[clamp(5rem,30vw,6rem)]", i = 1 }: { children: ReactNode; size?: string; i?: number }) {
  return (
    <span className="rise mt-1" style={at(i)}>
      <span className={`tnum ${size} font-semibold leading-[0.92] tracking-[-0.04em] text-ink`}>{children}</span>
    </span>
  );
}
/** The serif voice: one line of commentary, pinned to the bottom of the stage. */
function Voice({ children, i = 4 }: { children: ReactNode; i?: number }) {
  return (
    <p className="standfirst rv mt-auto pt-4 text-[1.1875rem] leading-snug text-ink" style={at(i)}>
      {children}
    </p>
  );
}
function GameCard({ label, g, detail, photo, i }: { label: string; g: GameLite; detail: string; photo?: string | null; i: number }) {
  return (
    <div className="rv flex gap-3 rounded-lg border border-border bg-surface px-3.5 py-3" style={at(i)}>
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element -- ESPN CDN photo, already sized
        <img src={photo} alt="" className="h-14 w-14 shrink-0 rounded object-cover" loading="lazy" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-semibold text-ink">{label}</span>
          <span className="tnum text-muted">{fmtDate(g.date)}</span>
        </div>
        <div className="mt-1.5">
          <GameLine g={g} size={photo ? 16 : 22} />
        </div>
        <p className="mt-1 text-xs text-muted">{detail}</p>
      </div>
    </div>
  );
}

// --- slides --------------------------------------------------------------------------

function Cover({ w, v }: { w: WrappedData; v: Voice }) {
  // Enough logos to fill a seamless loop, split across two rows running opposite ways.
  const base = w.teamsThisYear.length ? w.teamsThisYear : [];
  const loop = base.length ? Array.from({ length: Math.ceil(10 / base.length) }, () => base).flat() : [];
  const rowA = loop.filter((_, k) => k % 2 === 0);
  const rowB = loop.filter((_, k) => k % 2 === 1);
  const Row = ({ teams, rev }: { teams: TeamLite[]; rev?: boolean }) =>
    teams.length ? (
      <div className="overflow-hidden">
        <div className="marquee gap-3" data-dir={rev ? "rev" : undefined} style={{ "--marquee-s": `${teams.length * 4}s` } as CSSProperties}>
          {[...teams, ...teams].map((t, k) => (
            <TeamLogo key={k} url={t.logoUrl} alt="" size={40} />
          ))}
        </div>
      </div>
    ) : null;
  return (
    <>
      <p className="rv text-sm font-semibold text-muted" style={at(0)}>
        {v.handle}
      </p>
      <span className="rise mt-6" style={at(1)}>
        <span className="tnum text-[clamp(5rem,32vw,6rem)] font-semibold leading-[0.85] tracking-[-0.04em]">{w.year}</span>
      </span>
      <h1 className="nameplate rv mt-3 text-[2.75rem] leading-[0.95]" style={at(2)}>
        {v.shared ? "A year" : "Your year"}
        <br />
        in the stands.
      </h1>
      <div className="rv mt-auto space-y-3" style={at(4)} aria-hidden>
        <Row teams={rowA} />
        <Row teams={rowB} rev />
      </div>
      <p className="standfirst rv mt-5 text-[1.0625rem] text-muted" style={at(5)}>
        Tap to begin.
      </p>
    </>
  );
}

function Games({ w, v }: { w: WrappedData; v: Voice }) {
  const max = Math.max(...w.perLeague.map((l) => l.count));
  return (
    <>
      <Kicker>This year {v.you} went to</Kicker>
      <Figure size="text-[clamp(6rem,40vw,6rem)]">
        <CountUp value={w.totalGames} />
      </Figure>
      <p className="nameplate rv text-[2rem] leading-none" style={at(2)}>
        {w.totalGames === 1 ? "game." : "games."}
      </p>
      <div className="mt-8 space-y-2.5">
        {w.perLeague.map((l, k) => (
          <div key={l.code} className="rv flex items-center gap-3" style={at(3 + k)}>
            <span className="w-10 text-sm font-semibold">{l.code}</span>
            <span className="h-3 flex-1">
              <span
                className="grow-x block h-full rounded-sm bg-[var(--ink)]"
                style={{ width: `${(l.count / max) * 100}%`, ...at(k) }}
              />
            </span>
            <span className="tnum w-6 text-right text-sm">{l.count}</span>
          </div>
        ))}
      </div>
      {w.firstGame && w.lastGame && w.firstGame.id !== w.lastGame.id && (
        <Voice i={4 + w.perLeague.length}>
          From {fmtDate(w.firstGame.date)}
          {w.firstGame.venueName ? ` at ${w.firstGame.venueName}` : ""} to {fmtDate(w.lastGame.date)}
          {w.lastGame.venueName ? ` at ${w.lastGame.venueName}` : ""}.
        </Voice>
      )}
    </>
  );
}

function FrontPage({ w, v }: { w: WrappedData; v: Voice }) {
  const { lead, more } = w.frontPage;
  if (!lead) return null;
  // Lead first, then the rest of the year in date order. Photo: the recap photo, else a
  // play still from that game, else the stadium.
  const stories = [lead, ...more].map((g) => {
    const m = w.moments[g.id];
    return {
      headline: m?.headline ?? "",
      image: m?.image?.url ?? m?.videos?.find((v) => v.thumbnail)?.thumbnail ?? m?.venueImage ?? null,
      date: fmtDate(g.date),
      venue: g.venueName,
      url: recapUrl(g),
    };
  });
  return (
    <>
      <div className="rv flex items-baseline justify-between" style={at(0)}>
        <p className="nameplate text-[1.75rem] leading-none">The Front Page</p>
        <span className="tnum text-xs text-muted">{w.year}</span>
      </div>
      <hr className="rule-ledger rv mt-3" style={at(0)} />
      <div className="rv" style={at(1)}>
        <FrontPageCarousel stories={stories} />
      </div>
      <p className="mt-auto pt-3 text-[10px] text-faint">Headlines &amp; photos: AP via ESPN</p>
    </>
  );
}

function Record({ w, v }: { w: WrappedData; v: Voice }) {
  const decided = w.record.wins + w.record.losses;
  const pct = decided ? w.record.wins / decided : 0;
  const winning = pct >= 0.5;
  return (
    <>
      <Kicker>With {v.you} in the building, {v.their} teams went</Kicker>
      <Figure size="text-[clamp(5rem,30vw,6rem)]">
        <CountUp value={w.record.wins} />–<CountUp value={w.record.losses} delay={500} />
        {w.record.ties > 0 && <>–{w.record.ties}</>}
      </Figure>
      <p className="rv mt-3 text-lg font-semibold" style={at(2)}>
        {winning ? "A winning record." : "A losing record."}{" "}
        <span className="tnum font-normal text-muted">{Math.round(pct * 100)}% wins</span>
      </p>
      {/* the season, game by game — letters carry the result, not colour */}
      <div className="mt-6" aria-label={`Results in order: ${w.results.map((r) => r.result).join(" ")}`}>
        <div className="flex flex-wrap gap-1.5">
          {w.results.map((r, k) => (
            <span
              key={k}
              title={`${fmtDate(r.date)}${r.opponent ? ` vs ${r.opponent.abbreviation}` : ""}`}
              className={`tile-in tnum flex h-9 w-9 items-center justify-center rounded-md text-sm font-bold ${
                r.result === "W" ? "bg-[var(--ink)] text-[var(--bg)]" : "border-2 border-[var(--ink)] text-ink"
              }`}
              style={at(k)}
              aria-hidden
            >
              {r.result}
            </span>
          ))}
        </div>
        {w.longestWinStreak > 1 && (
          <p className="rv mt-3 text-sm text-muted" style={at(3)}>
            Best run: <span className="tnum font-semibold text-ink">{w.longestWinStreak}</span> straight wins.
          </p>
        )}
      </div>
      <Voice i={5}>
        {pct >= 0.65
          ? `Certified good-luck charm. ${v.Their} teams should be buying ${v.their} tickets.`
          : pct >= 0.5
            ? "More good nights than bad. A winning season in the stands."
            : pct > 0.35
              ? `Some tough nights. ${v.You} kept showing up anyway.`
              : "A rough year to be in the building. Loyalty like this gets remembered."}
      </Voice>
    </>
  );
}

function TopTeam({ w, v }: { w: WrappedData; v: Voice }) {
  const t = w.topTeam!.team;
  return (
    <>
      <Kicker>The team {v.you} saw most</Kicker>
      <div className="zoom-in mt-10 flex justify-center" style={at(1)}>
        <TeamLogo url={t.logoUrl} alt={t.name} size={168} />
      </div>
      <p className="nameplate rv mt-8 text-center text-[2.5rem] leading-[0.95]" style={at(3)}>
        {t.name}
      </p>
      <p className="rv mt-3 text-center text-lg" style={at(4)}>
        <span className="tnum font-semibold">
          <CountUp value={w.topTeam!.games} delay={900} />
        </span>{" "}
        {w.topTeam!.games === 1 ? "game" : "games"} in person
      </p>
      <Voice i={6}>
        {w.teamsSeen > 1 ? `Out of ${w.teamsSeen} teams ${v.you} watched this year.` : "One team, all year."}
      </Voice>
    </>
  );
}

function MomentOfYear({ w, v }: { w: WrappedData; v: Voice }) {
  const mo = w.momentOfYear!;
  const { game: g, play } = mo;
  const onVideo = loopable(mo.clip);
  const team = play.side === "home" ? g.home : play.side === "away" ? g.away : null;
  const toTeam = (homeWp: number | null) =>
    homeWp == null ? null : Math.round((play.side === "away" ? 1 - homeWp : homeWp) * 100);
  const before = toTeam(play.homeWpBefore);
  const after = toTeam(play.homeWpAfter);
  // Hero: the play's own still; else another still from that game; else the stadium.
  // Skip the recap photo the front page already led with.
  const leadSrc = w.frontPage.lead ? w.moments[w.frontPage.lead.id]?.image?.url : null;
  const otherStill = (w.moments[g.id]?.videos ?? []).find((v) => v.thumbnail && v.thumbnail !== leadSrc);
  const live = liveVideos(w.moments[g.id]);
  const hero = onVideo
    ? null
    : mo.clip?.thumbnail
      ? clipMedia(mo.clip)
      : mo.photo && mo.photo.src !== leadSrc
      ? media(mo.photo)
      : otherStill
        ? media({ src: otherStill.thumbnail!, caption: otherStill.headline, date: g.date, gameId: g.id, video: live.includes(otherStill) ? otherStill : null })
        : w.moments[g.id]?.venueImage
          ? media({ src: w.moments[g.id]!.venueImage!, caption: g.venueName, date: g.date, gameId: g.id, video: null })
          : null;
  const color = barColor(team);
  return (
    <div className={onVideo ? "mt-auto" : "contents"}>
      <Kicker>The moment of {v.your} year</Kicker>
      {hero && (
        <div className="zoom-in mt-4" style={at(1)}>
          <HeroPhoto item={hero} />
        </div>
      )}
      <p className="rv tnum mt-4 text-xs text-muted" style={at(2)}>
        {fmtDate(g.date)}
        {play.when ? ` · ${play.when}` : ""}
      </p>
      <p
        className={`rv mt-1.5 font-semibold leading-[1.12] tracking-tight text-ink [text-wrap:balance] ${hero ? "text-[1.5rem]" : "text-[2.5rem]"}`}
        style={at(3)}
      >
        {play.text}
      </p>
      {before != null && after != null && team ? (
        <div className="rv mt-5" style={at(4)}>
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold">{team.nickname} win chance</span>
            <span className="tnum text-sm">
              <span className="text-muted">{before}%</span> → <span className="text-2xl font-semibold text-ink"><CountUp value={after} delay={900} />%</span>
            </span>
          </div>
          <div className="relative mt-2 h-3 overflow-hidden rounded-full bg-surface-2">
            <span className="absolute inset-y-0 left-0 opacity-35" style={{ width: `${before}%`, background: color }} />
            <span className="wrapped-bar absolute inset-y-0 left-0" style={{ width: `${after}%`, background: color }} />
          </div>
        </div>
      ) : (
        <p className="rv mt-4 text-base text-muted" style={at(4)}>
          The score that held up.
        </p>
      )}
      <div className="rv mt-5" style={at(5)}>
        <GameLine g={g} size={22} />
      </div>
      {onVideo && (
        <div className="rv mt-5" style={at(6)}>
          <WatchButton item={clipMedia(mo.clip!)} label="Watch with sound" />
        </div>
      )}
      <Voice i={onVideo ? 7 : 6}>
        And {v.you} {v.were} there{g.venueName ? `, at ${g.venueName}` : ""}.
      </Voice>
    </div>
  );
}

function Videos({ w, v }: { w: WrappedData; v: Voice }) {
  const items: MediaItem[] = w.videos.slice(0, 4).map(({ game: g, video: v }) => ({
    src: v.thumbnail,
    caption: v.headline,
    date: fmtDate(g.date),
    video: { url: v.url, headline: v.headline },
    duration: v.duration,
  }));
  return (
    <>
      <Kicker>Watch it again</Kicker>
      <p className="standfirst rv mt-1 text-[1.0625rem] text-ink" style={at(1)}>
        Highlights from games {v.you} {v.were} at.
      </p>
      <div className="rv" style={at(2)}>
        <VideoTiles items={items} />
      </div>
      <p className="mt-auto pt-3 text-[11px] text-muted">Clips play in ESPN&apos;s player.</p>
    </>
  );
}

function Clips({ w, v }: { w: WrappedData; v: Voice }) {
  const credit = (c: WrappedClip) =>
    c.source === "mlb" ? "MLB.com" : c.source === "nhl" ? "NHL.com" : c.source === "youtube" ? c.credit ?? "YouTube" : "ESPN";
  const items: ReelItem[] = w.clips.map((c) => ({
    key: c.key,
    headline: c.headline,
    date: fmtDate(c.date),
    thumbnail: c.thumbnail,
    mp4: c.mp4,
    hls: c.hls,
    embed: c.embed,
    page: c.page,
    credit: credit(c),
    vertical: c.vertical,
    external: c.external,
    teamLogo: c.team?.logoUrl ?? null,
    teamName: c.team?.name ?? null,
  }));
  return (
    <>
      <ClipReels items={items} />
      {/* title card, over the first clip, under the chrome */}
      <p className="nameplate rv pointer-events-none relative text-[1.75rem] leading-none text-white" style={at(0)}>
        {v.Your} year in clips
      </p>
    </>
  );
}

function RoadTripSlide({ w, v }: { w: WrappedData; v: Voice }) {
  const t = w.roadTrip!;
  const stadiums = new Set(t.stops.map((s) => s.name)).size;
  const first = t.stops[0];
  const farthest = t.stops.reduce((a, b) => (Math.abs(b.lng - first.lng) + Math.abs(b.lat - first.lat) > Math.abs(a.lng - first.lng) + Math.abs(a.lat - first.lat) ? b : a));
  return (
    <>
      <Kicker>{v.shared ? `${v.handle} on the road` : "You on the road"}</Kicker>
      <Figure size="text-[clamp(4rem,22vw,5.5rem)]">
        <CountUp value={t.miles} commas duration={1800} />
      </Figure>
      <p className="nameplate rv text-[1.75rem] leading-none" style={at(2)}>
        miles between stadiums.
      </p>
      <div className="mt-6" aria-hidden={false}>
        <RoadTripMap trip={t} />
      </div>
      <Voice i={4}>
        {plural(stadiums, "stadium")}
        {t.states > 1 ? ` in ${t.states} states` : ""}
        {farthest && farthest.name !== first.name && farthest.city ? `, as far as ${farthest.city}` : ""}.
      </Voice>
    </>
  );
}

function Stadiums({ w, v }: { w: WrappedData; v: Voice }) {
  return (
    <>
      {/* on the photo stage everything sits low, over the scrim */}
      <div className="mt-auto">
        <Kicker>Stadiums &amp; arenas</Kicker>
        <Figure i={1}>
          <CountUp value={w.venues} />
        </Figure>
        {w.newVenues.length > 0 && (
          <div className="rv mt-4" style={at(2)}>
            <p className="text-base font-semibold">
              <span className="tnum">{w.newVenues.length}</span> first-time {w.newVenues.length === 1 ? "visit" : "visits"}
            </p>
            <ul className="mt-1.5 space-y-0.5 text-sm text-muted">
              {w.newVenues.slice(0, 4).map((v) => (
                <li key={v}>{v}</li>
              ))}
              {w.newVenues.length > 4 && <li>+{w.newVenues.length - 4} more</li>}
            </ul>
          </div>
        )}
        {w.topVenue && w.topVenue.games > 1 && (
          <p className="standfirst rv mt-5 text-[1.1875rem] leading-snug" style={at(3)}>
            Home away from home: {w.topVenue.name}, {plural(w.topVenue.games, "time")}.
          </p>
        )}
        {w.venuePhoto && (
          <p className="rv mt-3 text-[10px] text-faint" style={at(4)}>
            Pictured: {w.venuePhoto.name}
          </p>
        )}
      </div>
    </>
  );
}

function NewTeams({ w, v }: { w: WrappedData; v: Voice }) {
  const shown = w.newTeams.slice(0, 15);
  return (
    <>
      <Kicker>New teams checked off</Kicker>
      <Figure>
        <CountUp value={w.newTeams.length} />
      </Figure>
      <div className="mt-7 flex flex-wrap gap-3">
        {shown.map((t, k) => (
          <span key={t.id} className="colorize-in" style={at(k)} title={t.name}>
            <TeamLogo url={t.logoUrl} alt={t.name} size={40} />
          </span>
        ))}
        {w.newTeams.length > shown.length && (
          <span className="tnum self-center text-sm text-muted">+{w.newTeams.length - shown.length}</span>
        )}
      </div>
      <Voice i={4}>Logos that went from gray to colour this year.</Voice>
    </>
  );
}

/** What a sport's score counts: runs, goals or points. */
const scoreWord = (league: string) => (league === "MLB" ? "runs" : league === "NHL" || league === "MLS" || league === "NWSL" ? "goals" : "points");

function BigGames({ w, v }: { w: WrappedData; v: Voice }) {
  let k = 1;
  const cards = [
    w.bestWin && (
      <GameCard key="b" i={k++} label="Best win" g={w.bestWin} detail={`Won by ${margin(w.bestWin)}`} photo={w.moments[w.bestWin.id]?.image?.url} />
    ),
    w.heartbreaker && (
      <GameCard key="h" i={k++} label="The heartbreaker" g={w.heartbreaker} detail={`Lost by ${margin(w.heartbreaker)}`} photo={w.moments[w.heartbreaker.id]?.image?.url} />
    ),
    ...w.highestScoring
      .filter((g) => g.id !== w.bestWin?.id && g.id !== w.heartbreaker?.id)
      .slice(0, 3)
      .map((g) => (
        <GameCard
          key={`s${g.id}`}
          i={k++}
          label={`Most ${scoreWord(g.leagueCode)}${w.highestScoring.length > 1 ? ` · ${g.leagueCode}` : ""}`}
          g={g}
          detail={`${(g.homeScore ?? 0) + (g.awayScore ?? 0)} combined`}
          photo={w.moments[g.id]?.image?.url}
        />
      )),
  ].filter(Boolean);
  return (
    <>
      <Kicker>{v.shared ? "The ones worth talking about" : "The ones you\u2019ll talk about"}</Kicker>
      <div className="mt-5 space-y-2.5">{cards}</div>
      {w.playoffGames > 0 && <Voice i={k + 1}>Plus {plural(w.playoffGames, "playoff game")}. The big stage.</Voice>}
    </>
  );
}

function Players({ w, v }: { w: WrappedData; v: Voice }) {
  return (
    <>
      <Kicker>Players {v.you} saw play</Kicker>
      <Figure>
        <CountUp value={w.playersSeen} />
      </Figure>
      {w.topPlayer && (
        <MaybeLink
          href={v.shared ? null : `/players/${w.topPlayer.id}`}
          className="rv mt-6 flex items-center gap-4 rounded-lg border border-border bg-surface px-4 py-3 transition-colors hover:bg-surface-2"
          style={at(2)}
        >
          <PlayerHeadshot url={w.topPlayer.headshotUrl} name={w.topPlayer.name} size={64} />
          <span>
            <span className="block text-xs text-muted">Seen most</span>
            <span className="block text-lg font-semibold leading-tight">{w.topPlayer.name}</span>
            <span className="tnum block text-xs text-muted">{plural(w.topPlayer.games, "game")}</span>
          </span>
        </MaybeLink>
      )}
      {w.mvps.length > 0 && (
        <div className="rv mt-5" style={at(3)}>
          <p className="text-sm font-semibold">League MVPs {v.you} saw</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {w.mvps.slice(0, 6).map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-border py-0.5 pl-0.5 pr-2.5 text-xs">
                <PlayerHeadshot url={p.headshotUrl} name={p.name} size={24} />
                {p.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function MonthAndBuddy({ w, v }: { w: WrappedData; v: Voice }) {
  const bm = w.busiestMonth;
  const buddy = !v.shared && w.topFriend && w.topFriend.games > 0 ? w.topFriend : null;
  return (
    <div className="my-auto pb-10">
      {bm && bm.games >= 3 && (
        <>
          <Kicker>{v.Your} busiest month</Kicker>
          <Figure size="text-[clamp(3.25rem,17vw,4.5rem)]">{MONTHS[bm.month]}</Figure>
          <p className="rv tnum mt-2 text-lg" style={at(2)}>
            {plural(bm.games, "game")}
          </p>
        </>
      )}
      {buddy && (
        <div className={bm && bm.games >= 3 ? "mt-12" : ""}>
          <Kicker i={3}>Your stadium buddy</Kicker>
          <p className="nameplate rv mt-2 text-[2.5rem] leading-none" style={at(4)}>
            {buddy.username ? (
              <Link href={`/u/${buddy.username}`} className="hover:underline">
                @{buddy.username}
              </Link>
            ) : (
              buddy.name
            )}
          </p>
          <p className="rv tnum mt-2 text-lg" style={at(5)}>
            {plural(buddy.games, "game")} together
          </p>
          <p className="standfirst rv mt-6 text-[1.1875rem] leading-snug" style={at(6)}>
            The best seat in the house is the one next to a friend.
          </p>
        </div>
      )}
    </div>
  );
}

function Summary({ w, v }: { w: WrappedData; v: Voice }) {
  const decided = w.record.wins + w.record.losses;
  const cells: [string, ReactNode][] = [
    ["Games", w.totalGames],
    ["Record", decided ? rec(w.record) : "—"],
    ["Venues", w.venues],
    ["New teams", w.newTeams.length],
    ["Players seen", w.playersSeen],
    ["Playoff games", w.playoffGames],
  ];
  return (
    <>
      <div className="rv flex items-baseline justify-between" style={at(0)}>
        <h2 className="nameplate text-[2.25rem] leading-none">
          <span className="tnum">{w.year}</span> Wrapped
        </h2>
        <span className="text-sm font-semibold">{v.handle}</span>
      </div>
      <hr className="rule-ledger rv mt-3" style={at(0)} />
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5">
        {cells.map(([label, value], k) => (
          <div key={label} className="rv" style={at(1 + k)}>
            <dd className="tnum text-[2.5rem] font-semibold leading-none tracking-[-0.03em]">{value}</dd>
            <dt className="mt-1 text-sm font-medium text-muted">{label}</dt>
          </div>
        ))}
      </dl>
      {w.topTeam && (
        <div className="rv mt-6 flex items-center gap-3" style={at(8)}>
          <TeamLogo url={w.topTeam.team.logoUrl} alt={w.topTeam.team.name} size={36} />
          <span className="text-sm">
            <span className="block text-xs text-muted">Most seen</span>
            <span className="font-semibold">{w.topTeam.team.name}</span>
          </span>
        </div>
      )}
      {v.shared ? (
        <div className="rv mt-auto pt-4" style={at(9)}>
          <p className="standfirst text-[1.1875rem] leading-snug">Been to a few games yourself?</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link href="/sign-in" className="rounded-full bg-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--bg)]">
              Make your own on Attended
            </Link>
            {v.shareToken && (
              <Link href={`/s/${v.shareToken}`} className="rounded-full border border-[var(--ink)] px-4 py-2 text-sm font-semibold">
                Every game {v.handle} has been to
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="rv mt-auto pt-4" style={at(9)}>
          <p className="standfirst text-[1.1875rem] leading-snug">Send the whole thing to the group chat.</p>
          <div className="mt-3 flex items-center gap-2">
            <ShareWrapped initialToken={v.shareToken} year={w.year} displayName={v.displayName} />
            <Link href="/" className="rounded-full border border-[var(--ink)] px-4 py-2 text-sm font-semibold">
              Done
            </Link>
          </div>
        </div>
      )}
    </>
  );
}

// --- the running order ------------------------------------------------------------

export function buildSlides(w: WrappedData, v: Voice): StorySlide[] {
  if (w.totalGames === 0) {
    return [
      {
        tone: "night",
        content: (
          <>
            <Kicker>{v.Your} {w.year} in the stands</Kicker>
            <Figure>0</Figure>
            <p className="rv mt-4 text-lg" style={at(2)}>
              Nothing logged for {w.year} yet.
            </p>
            <Voice>
              Every season starts somewhere.
              {!v.shared && (
                <>
                  {" "}
                  <Link href="/log" className="not-italic text-primary hover:text-primary-hover">
                    Log a game →
                  </Link>
                </>
              )}
            </Voice>
          </>
        ),
      },
    ];
  }

  const s: StorySlide[] = [];
  const decided = w.record.wins + w.record.losses;
  const pct = decided ? w.record.wins / decided : 0;

  s.push({ tone: "night", content: <Cover w={w} v={v} /> });
  s.push({ tone: "cobalt", content: <Games w={w} v={v} /> });
  if (w.frontPage.lead) s.push({ tone: "paper", content: <FrontPage w={w} v={v} /> });
  if (decided > 0) s.push({ tone: pct >= 0.5 ? "win" : "loss", content: <Record w={w} v={v} /> });
  if (w.topTeam) s.push({ tone: "team", ...teamStage(w.topTeam.team), content: <TopTeam w={w} v={v} /> });
  if (w.momentOfYear) {
    const c = w.momentOfYear.clip;
    s.push(
      loopable(c)
        ? { tone: "photo", image: c!.thumbnail ?? undefined, video: { mp4: c!.mp4, hls: c!.hls, embed: c!.embed, vertical: c!.vertical }, content: <MomentOfYear w={w} v={v} /> }
        : { tone: "night", content: <MomentOfYear w={w} v={v} /> }
    );
  }
  if (w.clips.length >= 3) s.push({ tone: "night", content: <Clips w={w} v={v} /> });
  else if (w.videos.length > 0) s.push({ tone: "cobalt", content: <Videos w={w} v={v} /> });
  if (w.venues > 0)
    s.push({
      tone: w.venuePhoto ? "photo" : "night",
      image: w.venuePhoto?.src,
      content: <Stadiums w={w} v={v} />,
    });
  if (w.roadTrip) s.push({ tone: "night", content: <RoadTripSlide w={w} v={v} /> });
  if (w.newTeams.length > 0) s.push({ tone: "night", content: <NewTeams w={w} v={v} /> });
  if (w.bestWin || w.heartbreaker || w.highestScoring.length) s.push({ tone: "cobalt", content: <BigGames w={w} v={v} /> });
  if (w.playersSeen > 0) s.push({ tone: "night", content: <Players w={w} v={v} /> });
  if ((w.busiestMonth && w.busiestMonth.games >= 3) || (!v.shared && w.topFriend && w.topFriend.games > 0))
    s.push({ tone: "cobalt", content: <MonthAndBuddy w={w} v={v} /> });
  s.push({ tone: "gold", content: <Summary w={w} v={v} /> });
  return s;
}
