"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Volume2, VolumeX } from "lucide-react";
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

/**
 * "Your year in clips": short highlights, reels-style. Swipe (or scroll / ↑↓) up
 * through them; the one on screen loops with sound on, one tap on the speaker mutes
 * all of them. Only the visible clip (and its neighbors) load. Clips we can only
 * show in the league's / ESPN's / YouTube's own player play in that player; YouTube
 * ones loop like the rest (the sound button drives them too).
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
    youtubeCommand(frame.current, muted ? "mute" : "unMute");
    if (!muted) youtubeCommand(frame.current, "playVideo");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a sound toggle
  }, [muted]);

  // A YouTube reel always loads muted (browsers block sound until asked) with a
  // fixed URL — the sound button talks to it instead of reloading it. If sound is
  // already on, it's turned on once the player is up.
  const ytLoad = useMemo(
    () => ({
      autoplay: asked.current || !(typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches),
      unmute: !muted,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per clip, not per toggle
    [active]
  );

  // What the on-screen YouTube reel is doing. Phones often won't start an embedded
  // player on their own (or pause it when it's unmuted): the poster covers it until
  // it really plays; if it won't, it retries muted, and failing that the player
  // itself takes the tap (its play button) instead of the tap turning the page.
  const [ytPlaying, setYtPlaying] = useState(false);
  const [ytStalled, setYtStalled] = useState(false);
  const ytState = useRef(-1);
  const ytTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearYtTimers = () => {
    ytTimers.current.forEach(clearTimeout);
    ytTimers.current = [];
  };
  useEffect(() => {
    clearYtTimers();
    ytState.current = -1;
    setYtPlaying(false);
    setYtStalled(false);
    return clearYtTimers;
  }, [active]);
  const onYtState = (st: number) => {
    ytState.current = st;
    if (st === 1) {
      setYtPlaying(true);
      setYtStalled(false);
    }
  };
  const going = () => ytState.current === 1 || ytState.current === 3;
  const onFrameLoad = () => {
    if (!ytLoad.autoplay) return;
    const later = (ms: number, f: () => void) => ytTimers.current.push(setTimeout(f, ms));
    // The player takes a moment to listen after the page loads.
    if (ytLoad.unmute)
      for (const ms of [300, 1000, 2000])
        later(ms, () => {
          youtubeCommand(frame.current, "unMute");
          youtubeCommand(frame.current, "playVideo");
        });
    // Not moving: try again silently (the speaker shows muted).
    later(3000, () => {
      if (going()) return;
      youtubeCommand(frame.current, "mute");
      youtubeCommand(frame.current, "playVideo");
      if (ytLoad.unmute) setMuted(true);
    });
    // Still not: hand the tap to the player.
    later(5500, () => {
      if (!going()) setYtStalled(true);
    });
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

  return (
    <div className="absolute inset-0">
      <div
        ref={track}
        className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-roledescription="carousel"
        aria-label="Your year in clips"
      >
        {items.map((it, k) => {
          const near = Math.abs(k - active) <= 1;
          const file = it.mp4 || it.hls;
          const yt = youtubeId(it.embed);
          const tall = yt && it.vertical;
          return (
            <section
              key={it.key}
              data-idx={k}
              className="relative flex h-full snap-start snap-always items-center overflow-hidden"
              aria-roledescription="slide"
              aria-label={`${k + 1} of ${items.length}: ${it.headline}`}
            >
              {/* backdrop: the same frame, blurred to fill the tall stage */}
              {it.thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element -- league clip still
                <img src={it.thumbnail} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl" />
              )}
              <div className="absolute inset-0 bg-[oklch(0.17_0.02_258/0.45)]" />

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
                ) : yt && k === active ? (
                  <>
                    {/* Not clickable: swipes over it must scroll the reels, not the player.
                        Taller than its box by YouTube's title strip at each end, so the
                        player's own title overlay is cropped off (the caption says it). */}
                    <YouTubeFrame
                      frameRef={(f) => {
                        frame.current = f;
                      }}
                      src={youtubeSrc(yt, { ambient: true, muted: true, autoplay: ytLoad.autoplay })}
                      title={it.headline}
                      hidden
                      onLoad={onFrameLoad}
                      onState={onYtState}
                      onBlocked={() => setBlocked((b) => new Set(b).add(it.key))}
                      className={`absolute left-1/2 -translate-x-1/2 border-0 ${ytStalled ? "" : "pointer-events-none"} ${
                        tall
                          ? "top-[-72px] aspect-[9/16] h-[calc(100%+144px)] min-w-full"
                          : "top-[-60px] h-[calc(100%+120px)] w-full"
                      }`}
                    />
                    {/* Poster over the player until it's really playing (hides YouTube's own
                        loading / play-button chrome); lifted if the player needs a tap. */}
                    {it.thumbnail && !ytPlaying && !ytStalled && (
                      // eslint-disable-next-line @next/next/no-img-element -- poster while the player loads
                      <img src={it.thumbnail} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
                    )}
                  </>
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

              {/* caption, low on the stage like a reel */}
              <div className="absolute inset-x-0 bottom-0 bg-[linear-gradient(to_top,oklch(0.14_0.02_258/0.92),oklch(0.14_0.02_258/0))] px-6 pb-9 pt-16">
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
                {k === active && yt && ytStalled && (
                  <p className="mt-3 text-xs font-semibold text-white">Tap ▶ on the clip to play it</p>
                )}
                {k === 0 && items.length > 1 && (
                  <p className="mt-3 text-xs text-white/60">Swipe up for the next clip</p>
                )}
              </div>
            </section>
          );
        })}
      </div>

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
