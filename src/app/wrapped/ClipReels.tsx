"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Play, Volume2, VolumeX } from "lucide-react";
import { ClipVideo, YouTubeFrame, youtubeCommand, youtubeId, youtubeSrc } from "./Media";

export interface ReelItem {
  key: string;
  headline: string;
  date: string; // display date
  thumbnail: string | null;
  mp4: string | null;
  hls: string | null;
  embed: string | null;
  page: string;
  /** Whose clip, for the credit + link: "MLB.com", "Buffalo Bills", … */
  credit: string;
  /** 9:16 (YouTube Shorts): fills the stage instead of sitting in a 16:9 box. */
  vertical: boolean;
  /** Won't play embedded (NFL footage): a still with a way out to YouTube. */
  external: boolean;
  teamLogo: string | null;
  teamName: string | null;
}

const isPhone = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

// A see-through window in the middle of a full-size layer (the slit-polygon trick):
// taps there fall through to the YouTube player underneath, everywhere else they
// hit the layer (swipes scroll the reel, taps turn the page).
const HOLE: CSSProperties = {
  clipPath: "polygon(0% 0%, 0% 100%, 25% 100%, 25% 40%, 75% 40%, 75% 60%, 25% 60%, 25% 100%, 100% 100%, 100% 0%)",
};

/**
 * "Your year in clips": short highlights, reels-style. Swipe (or scroll / ↑↓) up
 * through them; the one on screen loops with sound on, one tap on the speaker mutes
 * all of them. Only the visible clip (and its neighbors) load.
 *
 * YouTube clips share ONE player that sits under the reel and swaps videos as you
 * swipe. Phones only let a YouTube player make sound after a tap on the player
 * itself, so there the first one shows "Tap for sound" over a hole in the reel; once
 * tapped, that same player keeps sound for every YouTube clip after it.
 *
 * Taps on the clip itself still turn the Wrapped page (left third back, rest on),
 * the same as every other slide.
 */
export function ClipReels({ items: all }: { items: ReelItem[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  // Clips that turn out to be blocked off YouTube (the player says so) drop out of
  // the reel; the next one slides into their place.
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const items = all.filter((it) => !it.external && !blocked.has(it.key));
  // Sound starts on: you got here by tapping through the story, which lets the
  // browser play with sound. If it still says no (or reduced motion), it starts muted.
  const [muted, setMuted] = useState(false);
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [phone] = useState(isPhone);
  // Until the first swipe, the reel shows how: a one-time peek of the next clip and
  // a "Swipe up" hint that stays put.
  const [swiped, setSwiped] = useState(false);
  useEffect(() => {
    if (active > 0) setSwiped(true);
  }, [active]);
  // Phones: has the shared YouTube player been tapped (so it may play sound)?
  const [ytUnlocked, setYtUnlocked] = useState(false);

  // Which clip is on screen.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.idx));
      },
      { root: el, threshold: 0.6 }
    );
    el.querySelectorAll("[data-idx]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  // Play the visible clip, pause the rest. Reduced motion: nothing starts on its
  // own (and it starts muted); the clip's poster shows until you tap the sound
  // button (which plays it).
  const reduced = useRef(false);
  // Under reduced motion, clips only move once you've asked for sound.
  const asked = useRef(false);
  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced.current) setMuted(true);
  }, []);
  const play = (v: HTMLVideoElement) =>
    v.play().catch((e: unknown) => {
      // Sound refused: carry on silently, with the speaker showing muted.
      if ((e as Error)?.name === "NotAllowedError" && !v.muted) {
        v.muted = true;
        setMuted(true);
        v.play().catch(() => {});
      }
    });
  useEffect(() => {
    videos.current.forEach((v, k) => {
      if (!v) return;
      if (k === active && (!reduced.current || asked.current)) play(v);
      else v.pause();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- muted handled below
  }, [active]);

  // --- the shared YouTube player ------------------------------------------------
  const cur = items[Math.min(active, items.length - 1)];
  const curYt = youtubeId(cur?.embed);
  const curTall = !!curYt && !!cur?.vertical;
  // The player is created once, with the first YouTube clip; later ones load into it.
  const [firstYt] = useState(() => all.map((it) => youtubeId(it.embed)).find(Boolean) ?? null);
  const loadedId = useRef<string | null>(firstYt);
  const ready = useRef(false);
  const ytSound = () => !muted && (!phone || ytUnlocked);

  // What it's doing: the clip's poster covers it until it really plays; if it won't
  // start, it retries muted, and failing that the player itself takes the tap.
  const [ytPlaying, setYtPlaying] = useState(false);
  const [ytStalled, setYtStalled] = useState(false);
  const ytState = useRef(-1);
  const ytTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearYtTimers = () => {
    ytTimers.current.forEach(clearTimeout);
    ytTimers.current = [];
  };
  const going = () => ytState.current === 1 || ytState.current === 3;
  const onYtState = (st: number) => {
    ytState.current = st;
    if (st === 1) {
      setYtPlaying(true);
      setYtStalled(false);
    } else if (st === 0) {
      // Ended: loop it like the rest.
      youtubeCommand(frame.current, "seekTo", [0, true]);
      youtubeCommand(frame.current, "playVideo");
    }
  };

  // Put the on-screen clip in the player (or pause it when a non-YouTube clip is up).
  const cue = () => {
    clearYtTimers();
    if (!ready.current) return;
    if (!curYt) {
      youtubeCommand(frame.current, "pauseVideo");
      return;
    }
    ytState.current = -1;
    setYtPlaying(false);
    setYtStalled(false);
    const auto = !reduced.current || asked.current;
    youtubeCommand(frame.current, ytSound() ? "unMute" : "mute");
    if (loadedId.current !== curYt) {
      youtubeCommand(frame.current, auto ? "loadVideoById" : "cueVideoById", [curYt]);
      loadedId.current = curYt;
    } else if (auto) {
      youtubeCommand(frame.current, "seekTo", [0, true]);
      youtubeCommand(frame.current, "playVideo");
    }
    if (!auto) return;
    const later = (ms: number, f: () => void) => ytTimers.current.push(setTimeout(f, ms));
    // Not moving: try again silently.
    later(3000, () => {
      if (going()) return;
      youtubeCommand(frame.current, "mute");
      youtubeCommand(frame.current, "playVideo");
      if (ytSound()) {
        if (phone) setYtUnlocked(false);
        else setMuted(true);
      }
    });
    // Still not: hand the tap to the player.
    later(5500, () => {
      if (!going()) setYtStalled(true);
    });
  };
  const cueRef = useRef(cue);
  cueRef.current = cue;
  useEffect(() => {
    cueRef.current();
    return clearYtTimers;
  }, [curYt, cur?.key]);

  // A tap on the player itself (the page loses focus to its frame): on phones that's
  // what allows it sound, so turn sound on and make sure it's playing (the tap may
  // have paused it). Then hand the keyboard back to the page.
  const soundRef = useRef({ muted, curYt });
  soundRef.current = { muted, curYt };
  useEffect(() => {
    const onBlur = () =>
      setTimeout(() => {
        if (!frame.current || document.activeElement !== frame.current || !soundRef.current.curYt) return;
        setYtUnlocked(true);
        setYtStalled(false);
        if (soundRef.current.muted) setMuted(false);
        youtubeCommand(frame.current, "unMute");
        youtubeCommand(frame.current, "playVideo");
        frame.current.blur();
      }, 0);
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, []);

  const firstSound = useRef(true);
  useEffect(() => {
    // The initial state needs no toggling (and mustn't start a reduced-motion clip).
    if (firstSound.current) {
      firstSound.current = false;
      return;
    }
    videos.current.forEach((v) => v && (v.muted = muted));
    const v = videos.current[active];
    if (!muted && v) play(v);
    if (curYt) {
      youtubeCommand(frame.current, ytSound() ? "unMute" : "mute");
      if (!muted) youtubeCommand(frame.current, "playVideo");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a sound toggle
  }, [muted, ytUnlocked]);

  // Phones: sound is on but the player hasn't been tapped yet → ask for the tap.
  const askTap = !!curYt && phone && !ytUnlocked && !muted && ytPlaying;
  const hole = !!curYt && (ytStalled || askTap);

  // Swipes by hand, for the slide whose reel can't scroll while its tap window is up.
  const swipeY = useRef<number | null>(null);
  const swipeHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      swipeY.current = e.touches[0]?.clientY ?? null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const start = swipeY.current;
      swipeY.current = null;
      const end = e.changedTouches[0]?.clientY;
      if (start == null || end == null || Math.abs(end - start) < 40) return;
      go(active + (end < start ? 1 : -1));
    },
  };

  const go = (n: number) => {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(items.length - 1, n));
    el.scrollTo({ top: next * el.clientHeight, behavior: "smooth" });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("[data-wrapped-modal]")) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        go(active + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        go(active - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const backdrop = (src: string | null) => (
    <>
      {src && (
        // eslint-disable-next-line @next/next/no-img-element -- the same frame, blurred to fill the tall stage
        <img src={src} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl" />
      )}
      <div className="absolute inset-0 bg-[oklch(0.17_0.02_258/0.45)]" />
    </>
  );

  return (
    <div className="absolute inset-0 bg-[oklch(0.17_0.02_258)]">
      {/* Under the reel: the one YouTube player, framed for the clip on screen.
          Taller than its box by YouTube's title strip at each end, so the player's
          own title overlay is cropped off (the caption says it). */}
      {firstYt && (
        <div className={`absolute inset-0 overflow-hidden ${curYt ? "" : "invisible"}`}>
          {backdrop(curYt ? cur?.thumbnail ?? null : null)}
          <div className={`overflow-hidden bg-black ${curTall ? "absolute inset-0" : "absolute inset-x-0 top-1/2 aspect-video -translate-y-1/2"}`}>
            <YouTubeFrame
              frameRef={(f) => {
                frame.current = f;
              }}
              src={youtubeSrc(firstYt, { ambient: true, muted: true, autoplay: false, loop: false })}
              title={cur?.headline ?? "Clip"}
              hidden
              onLoad={() => {
                // The player listens a moment after load.
                setTimeout(() => {
                  ready.current = true;
                  cueRef.current();
                }, 400);
              }}
              onState={onYtState}
              onBlocked={() => {
                const bad = all.find((it) => youtubeId(it.embed) === loadedId.current);
                loadedId.current = null;
                if (bad) setBlocked((b) => new Set(b).add(bad.key));
              }}
              className={`absolute left-1/2 -translate-x-1/2 border-0 ${
                curTall
                  ? "top-[-72px] aspect-[9/16] h-[calc(100%+144px)] min-w-full"
                  : "top-[-60px] h-[calc(100%+120px)] w-full"
              }`}
            />
          </div>
        </div>
      )}

      <div
        ref={track}
        // While a YouTube slide shows its tap window, the reel itself goes untouchable so
        // taps in the window reach the player below. (Phones won't scroll a list that
        // ignores touches, so that slide handles its own swipes meanwhile.)
        className={`${hole ? "pointer-events-none" : ""} ${swiped ? "" : "reel-nudge"} relative h-full snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
        aria-roledescription="carousel"
        aria-label="Your year in clips"
      >
        {items.map((it, k) => {
          const near = Math.abs(k - active) <= 1;
          const file = it.mp4 || it.hls;
          const yt = youtubeId(it.embed);
          const tall = !!yt && it.vertical;
          // A YouTube slide is see-through to the shared player once it's really playing
          // (or needs a tap); until then it shows the clip's still like any other.
          const live = !!yt && k === active && (ytPlaying || ytStalled);
          return (
            <section
              key={it.key}
              data-idx={k}
              className="relative flex h-full snap-start snap-always items-center overflow-hidden"
              {...(live && hole ? swipeHandlers : {})}
              aria-roledescription="slide"
              aria-label={`${k + 1} of ${items.length}: ${it.headline}`}
            >
              {yt ? (
                <>
                  {!live && (
                    <>
                      {backdrop(it.thumbnail)}
                      <div className={`overflow-hidden bg-black ${tall ? "absolute inset-0" : "relative aspect-video w-full"}`}>
                        {it.thumbnail && (
                          // eslint-disable-next-line @next/next/no-img-element -- clip still while the player loads
                          <img src={it.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
                        )}
                      </div>
                    </>
                  )}
                  {/* Takes swipes and page-turning taps over the player — except, when
                      the player needs a tap, through a window in the middle. */}
                  <div className="pointer-events-auto absolute inset-0" style={live && hole ? HOLE : undefined} />
                  {live && hole && (
                    <span className="pointer-events-none absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-[oklch(0.2_0.02_258)] shadow-lg">
                      {ytStalled ? (
                        <>
                          <Play size={14} fill="currentColor" /> Tap to play
                        </>
                      ) : (
                        <>
                          <Volume2 size={15} /> Tap for sound
                        </>
                      )}
                    </span>
                  )}
                </>
              ) : (
                <>
                  {backdrop(it.thumbnail)}
                  <div className={`overflow-hidden bg-black ${tall ? "absolute inset-0" : "relative aspect-video w-full"}`}>
                    {file && near ? (
                      <ClipVideo
                        videoRef={(v) => {
                          videos.current[k] = v;
                        }}
                        mp4={it.mp4}
                        hls={it.hls}
                        poster={it.thumbnail}
                        muted={muted}
                        loop
                        autoPlay={false}
                        className="h-full w-full object-cover"
                      />
                    ) : it.embed && k === active ? (
                      <iframe
                        src={it.embed + (it.embed.includes("?") ? "&" : "?") + "autoplay=muted"}
                        title={it.headline}
                        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                        allowFullScreen
                        className="h-full w-full border-0"
                      />
                    ) : it.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element -- league clip still
                      <img src={it.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : null}
                  </div>
                </>
              )}

              {/* caption, low on the stage like a reel */}
              <div className="pointer-events-auto absolute inset-x-0 bottom-0 bg-[linear-gradient(to_top,oklch(0.14_0.02_258/0.92),oklch(0.14_0.02_258/0))] px-6 pb-9 pt-16">
                <div className="flex items-center gap-2 text-xs text-white/75">
                  {it.teamLogo && (
                    // eslint-disable-next-line @next/next/no-img-element -- ESPN team logo
                    <img src={it.teamLogo} alt={it.teamName ?? ""} className="h-5 w-5 object-contain" />
                  )}
                  <span className="tnum">{it.date}</span>
                  <span aria-hidden>·</span>
                  <span className="tnum">
                    {k + 1}/{items.length}
                  </span>
                </div>
                <p className="mt-1.5 text-[1.3125rem] font-semibold leading-tight tracking-tight text-white [text-wrap:balance]">
                  {it.headline}
                </p>
                <a
                  href={it.page}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-0.5 text-xs font-semibold text-white/75 hover:text-white"
                >
                  {it.credit} <ArrowUpRight size={12} />
                </a>
              </div>
            </section>
          );
        })}
      </div>

      {/* How to get to the next clip, until you have. */}
      {!swiped && items.length > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[oklch(0.2_0.02_258)] shadow-lg">
            <ChevronUp size={15} strokeWidth={2.5} className="swipe-hint" aria-hidden />
            {phone ? "Swipe up for the next clip" : "Scroll or press ↓ for the next clip"}
          </span>
        </div>
      )}

      {/* controls: sound for all clips; up/down for mouse users */}
      <div className="absolute right-3 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            asked.current = true;
            setMuted((m) => !m);
          }}
          aria-label={muted ? "Turn sound on" : "Mute"}
          aria-pressed={!muted}
          className="rounded-full bg-[oklch(0.17_0.02_258/0.7)] p-2.5 text-white transition-colors hover:bg-[oklch(0.17_0.02_258)]"
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <button
          type="button"
          onClick={() => go(active - 1)}
          disabled={active === 0}
          aria-label="Previous clip"
          className="hidden rounded-full bg-[oklch(0.17_0.02_258/0.7)] p-2.5 text-white transition-colors hover:bg-[oklch(0.17_0.02_258)] disabled:opacity-30 sm:block"
        >
          <ChevronUp size={18} />
        </button>
        <button
          type="button"
          onClick={() => go(active + 1)}
          disabled={active === items.length - 1}
          aria-label="Next clip"
          className="hidden rounded-full bg-[oklch(0.17_0.02_258/0.7)] p-2.5 text-white transition-colors hover:bg-[oklch(0.17_0.02_258)] disabled:opacity-30 sm:block"
        >
          <ChevronDown size={18} />
        </button>
      </div>
    </div>
  );
}
