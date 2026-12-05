"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";

export interface Story {
  headline: string;
  image: string | null;
  date: string; // display date
  venue: string | null;
  /** The full AP recap on ESPN. */
  url: string | null;
}

/**
 * The front page as a carousel: one story (photo + headline) per page. Swipe on touch
 * (native scroll-snap), arrows or dots with a mouse. Marked `data-no-flip` so taps in
 * here never advance the Wrapped slide.
 */
export function FrontPageCarousel({ stories }: { stories: Story[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);

  // Keep the active dot in sync with swipes.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onScroll = () => setI(Math.round(el.scrollLeft / el.clientWidth));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const go = (n: number) => {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(stories.length - 1, n));
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    setI(next);
  };

  return (
    <div data-no-flip className="mt-4">
      <div
        ref={track}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-roledescription="carousel"
      >
        {stories.map((s, idx) => (
          <article
            key={idx}
            className="w-full shrink-0 snap-start"
            aria-roledescription="slide"
            aria-label={`${idx + 1} of ${stories.length}`}
            aria-hidden={idx !== i}
          >
            {/* The whole story (photo + headline) opens the recap, like a front-page tile. */}
            <a
              href={s.url ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={idx === i ? 0 : -1}
              className={`group block rounded-md ${s.url ? "" : "pointer-events-none"}`}
            >
              {s.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- ESPN/AP photo from the stored recap
                <img src={s.image} alt="" className="aspect-[4/3] w-full rounded-md object-cover" draggable={false} />
              ) : (
                <div className="aspect-[4/3] w-full rounded-md bg-surface-2" />
              )}
              <p className="mt-3 font-serif text-[1.3125rem] font-semibold leading-[1.15] tracking-[-0.01em] text-ink decoration-1 underline-offset-[3px] [text-wrap:balance] group-hover:underline">
                {s.headline}
              </p>
              <p className="tnum mt-1.5 flex items-center justify-between gap-2 text-xs text-muted">
                <span>
                  {s.date}
                  {s.venue ? ` · ${s.venue}` : ""}
                </span>
                {s.url && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 font-sans font-semibold text-ink">
                    Read the story <ArrowUpRight size={13} />
                  </span>
                )}
              </p>
            </a>
          </article>
        ))}
      </div>

      {stories.length > 1 && (
        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => go(i - 1)}
            disabled={i === 0}
            aria-label="Previous headline"
            className="rounded-full border border-border p-1.5 text-ink transition-colors hover:bg-surface-2 disabled:opacity-30"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="flex items-center gap-1.5">
            {stories.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => go(idx)}
                aria-label={`Headline ${idx + 1}`}
                aria-current={idx === i}
                className={`h-1.5 rounded-full transition-all ${idx === i ? "w-4 bg-ink" : "w-1.5 bg-border hover:bg-faint"}`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => go(i + 1)}
            disabled={i === stories.length - 1}
            aria-label="Next headline"
            className="rounded-full border border-border p-1.5 text-ink transition-colors hover:bg-surface-2 disabled:opacity-30"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
