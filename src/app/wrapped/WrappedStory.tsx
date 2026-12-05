"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { ClipVideo, YouTubeFrame, youtubeId, youtubeSrc } from "./Media";

export type Tone = "night" | "cobalt" | "paper" | "win" | "loss" | "team" | "gold" | "photo";

export interface StorySlide {
  content: ReactNode;
  tone: Tone;
  /** team tone: the team's colour and a contrast-safe ink for it. */
  teamBg?: string;
  teamInk?: string;
  /** photo tone: full-bleed background image (the poster, when there's a video). */
  image?: string;
  /** photo tone: a silent looping clip behind the slide (a file, or a YouTube embed). */
  video?: { mp4: string | null; hls: string | null; embed?: string | null; vertical?: boolean };
}

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function stageStyle(s: StorySlide): CSSProperties | undefined {
  return s.tone === "team" ? ({ "--team-bg": s.teamBg, "--team-ink": s.teamInk } as CSSProperties) : undefined;
}

/** One full-bleed stage: colour (or photo) + the slide's content. */
function Stage({
  slide,
  className = "",
  rm = false,
  onClick,
  onWipeEnd,
}: {
  slide: StorySlide;
  className?: string;
  /** Reduced motion: stills instead of moving backgrounds. */
  rm?: boolean;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onWipeEnd?: () => void;
}) {
  const yt = youtubeId(slide.video?.embed);
  const [ytBlocked, setYtBlocked] = useState(false);
  // Phones may not start a background player at all: the still stays over it until
  // it's really playing, so YouTube's play button never shows (or eats a tap).
  const [ytPlaying, setYtPlaying] = useState(false);
  return (
    <div
      data-tone={slide.tone}
      style={stageStyle(slide)}
      className={`stage absolute inset-0 ${className}`}
      onClick={onClick}
      // Children's reveal animations bubble here too; only the stage's own wipe counts.
      onAnimationEnd={(e) => e.target === e.currentTarget && onWipeEnd?.()}
    >
      {slide.tone === "photo" && (slide.image || slide.video) && (
        <>
          {slide.video && yt ? (
            <>
              {!rm && !ytBlocked && (
                // A moving picture, not a player: cropped to cover the stage, no
                // controls, and taps pass through to the slide. Blocked here → the still.
                <YouTubeFrame
                  src={youtubeSrc(yt, { ambient: true })}
                  title=""
                  hidden
                  onBlocked={() => setYtBlocked(true)}
                  onState={(st) => st === 1 && setYtPlaying(true)}
                  allow="autoplay; encrypted-media"
                  // Taller than the stage by YouTube's title strip at each end, so the
                  // player's own title overlay sits off-screen.
                  className={`pointer-events-none absolute left-1/2 top-[-72px] h-[calc(100%+144px)] -translate-x-1/2 border-0 ${
                    slide.video.vertical ? "aspect-[9/16] min-w-full" : "aspect-video"
                  }`}
                />
              )}
              {slide.image && !ytPlaying && (
                // eslint-disable-next-line @next/next/no-img-element -- clip still, over the player until it plays
                <img src={slide.image} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
              )}
            </>
          ) : slide.video ? (
            <ClipVideo
              mp4={slide.video.mp4}
              hls={slide.video.hls}
              poster={slide.image}
              muted
              loop
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- ESPN venue photo
            <img src={slide.image} alt="" className="zoom-in absolute inset-0 h-full w-full object-cover" />
          )}
          {/* Functional scrim so type over the photo holds contrast. */}
          <div className="absolute inset-0 bg-[linear-gradient(to_top,oklch(0.17_0.02_258)_38%,oklch(0.17_0.02_258/0.55)_62%,oklch(0.17_0.02_258/0.15))]" />
        </>
      )}
      <div className="relative flex h-full flex-col px-6 pb-8 pt-[4.5rem] sm:px-8">{slide.content}</div>
    </div>
  );
}

/**
 * Story player for the year in review. Full-bleed on phones, a 9:16 stage on
 * desktop. Advances only when you ask: tap/click empty space (left third back,
 * rest forward), the desktop chevrons, or ←/→/space. Reduced motion: no wipe.
 */
export function WrappedStory({ slides, year, closeHref = "/" }: { slides: StorySlide[]; year: number; closeHref?: string }) {
  const [i, setI] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  const [rm, setRm] = useState(false);
  const last = slides.length - 1;

  useEffect(() => {
    setRm(reducedMotion());
  }, []);

  const go = useCallback(
    (d: 1 | -1) => {
      setI((cur) => {
        const next = Math.max(0, Math.min(last, cur + d));
        if (next !== cur) {
          setPrev(cur);
          setDir(d);
        }
        return next;
      });
    },
    [last]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A photo/video viewer is open over the slides — its own keys win.
      if (document.querySelector("[data-wrapped-modal]")) return;
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  // Clamp: the slide list can shrink under us (e.g. a year with fewer slides).
  const slide = slides[Math.min(i, last)];

  return (
    <div
      className="relative mx-auto h-[100svh] w-full overflow-hidden bg-[oklch(0.17_0.02_258)] sm:h-[min(90svh,860px)] sm:w-[min(480px,calc(min(90svh,860px)*0.5625))] sm:rounded-2xl sm:shadow-[0_30px_80px_-20px_oklch(0_0_0/0.6)]"
    >
      {/* outgoing stage stays underneath while the incoming one wipes across */}
      {prev != null && prev !== i && !rm && <Stage key={`p${prev}`} slide={slides[prev]} />}
      <Stage
        key={i}
        slide={slide}
        rm={rm}
        className={prev != null && !rm ? (dir === 1 ? "wipe-in-next" : "wipe-in-prev") : ""}
        // Drop the outgoing stage once the wipe lands, so its clips stop playing.
        onWipeEnd={() => setPrev(null)}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a, button, iframe, [data-wrapped-modal], [data-no-flip]")) return;
          if (window.getSelection()?.toString()) return; // selecting text, not flipping
          const r = e.currentTarget.getBoundingClientRect();
          go(e.clientX - r.left < r.width / 3 ? -1 : 1);
        }}
      />

      {/* chrome: progress, year, close — inked for the current stage */}
      <div
        data-chrome
        data-tone={slide.tone}
        style={stageStyle(slide)}
        className="stage pointer-events-none absolute inset-x-0 top-0 z-20 !bg-transparent px-4 pt-3"
      >
        <div className="flex gap-1" aria-hidden>
          {slides.map((_, idx) => (
            <span key={idx} className="h-[3px] flex-1 overflow-hidden rounded-full bg-[color-mix(in_oklch,var(--ink)_28%,transparent)]">
              {idx <= i && <span className="block h-full w-full bg-[var(--ink)]" />}
            </span>
          ))}
        </div>
        <div className="mt-2.5 flex items-center justify-between text-xs">
          <span className="font-semibold tracking-tight">
            Attended <span className="tnum font-normal text-muted">{year}</span>
          </span>
          <div className="pointer-events-auto flex items-center gap-0.5">
            <Link href={closeHref} aria-label="Close" className="rounded-full p-1.5 transition-colors hover:bg-surface-2">
              <X size={17} />
            </Link>
          </div>
        </div>
      </div>

      {/* desktop step controls (phones tap the stage) */}
      <div data-chrome className="pointer-events-none absolute inset-x-0 bottom-3 z-20 hidden items-center justify-between px-3 sm:flex">
        {(["prev", "next"] as const).map((k) => {
          const disabled = k === "prev" ? i === 0 : i === last;
          return (
            <button
              key={k}
              type="button"
              onClick={() => go(k === "prev" ? -1 : 1)}
              disabled={disabled}
              aria-label={k === "prev" ? "Previous slide" : "Next slide"}
              data-tone={slide.tone}
              style={stageStyle(slide)}
              className="stage pointer-events-auto rounded-full !bg-transparent p-1.5 text-[var(--ink)] opacity-70 transition-opacity hover:opacity-100 disabled:invisible"
            >
              {k === "prev" ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
            </button>
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        Slide {i + 1} of {slides.length}
      </p>
    </div>
  );
}
