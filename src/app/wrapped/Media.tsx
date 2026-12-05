"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ExternalLink, Play, X } from "lucide-react";

/** One photo or clip on a Wrapped slide. Plain data so server slides can pass it in. */
export interface MediaItem {
  src: string | null; // photo / clip still
  caption: string | null;
  date: string; // display date ("Nov 26")
  /** A live ESPN clip: the viewer plays it instead of showing the still. */
  video: { url: string; headline: string } | null;
  /** A league clip: a file to play (MLB) or the league's own player (NHL). */
  clip?: {
    mp4: string | null;
    hls: string | null;
    embed: string | null;
    page: string;
    /** YouTube: the team channel that posted it ("Buffalo Bills"). */
    credit?: string | null;
    /** 9:16 (YouTube Shorts). */
    vertical?: boolean;
    /** Won't play embedded (NFL footage): a still that opens on YouTube. */
    external?: boolean;
  } | null;
  duration?: number | null;
}

/** Inline clip player: the MP4 (HLS only as a fallback when there's no MP4). */
export function ClipVideo({
  mp4,
  hls,
  poster,
  className,
  muted = false,
  loop = false,
  controls = false,
  autoPlay = true,
  videoRef,
}: {
  mp4: string | null;
  hls: string | null;
  poster?: string | null;
  className?: string;
  muted?: boolean;
  loop?: boolean;
  controls?: boolean;
  autoPlay?: boolean;
  videoRef?: (v: HTMLVideoElement | null) => void;
}) {
  const own = useRef<HTMLVideoElement | null>(null);
  // Ambient loops (muted + looping) don't start by themselves under reduced motion;
  // the poster stays, and the controls / tap-to-play still work.
  useEffect(() => {
    const v = own.current;
    if (v && muted && loop && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      v.autoplay = false;
      v.pause();
    }
  }, [muted, loop]);
  return (
    <video
      ref={(v) => {
        own.current = v;
        videoRef?.(v);
      }}
      className={className}
      poster={poster ?? undefined}
      muted={muted}
      loop={loop}
      controls={controls}
      autoPlay={autoPlay}
      playsInline
      preload="metadata"
    >
      {/* MP4 first: some browsers claim HLS support and then fail to decode it, and a
          failed source never falls back. HLS is only for clips without an MP4. */}
      {mp4 && <source src={mp4} type="video/mp4" />}
      {hls && !mp4 && <source src={hls} type="application/vnd.apple.mpegurl" />}
    </video>
  );
}

/** The video id of a YouTube embed URL, or null for any other player. */
export function youtubeId(embed: string | null | undefined): string | null {
  return embed?.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/)?.[1] ?? null;
}

/**
 * A YouTube embed URL. `ambient`: muted, looping, no controls — a moving picture
 * (reels, slide backgrounds). `enablejsapi` lets the page mute/unmute it.
 */
export function youtubeSrc(
  id: string,
  { ambient = false, muted = true, autoplay = true, loop }: { ambient?: boolean; muted?: boolean; autoplay?: boolean; loop?: boolean } = {}
): string {
  loop ??= ambient;
  const q = new URLSearchParams({ playsinline: "1", rel: "0", modestbranding: "1", enablejsapi: "1" });
  if (autoplay) q.set("autoplay", "1");
  if (ambient) {
    q.set("controls", "0");
    if (loop) {
      q.set("loop", "1");
      q.set("playlist", id); // YouTube only loops a single video as a playlist of one
    }
    q.set("disablekb", "1");
    q.set("iv_load_policy", "3");
  }
  if (muted) q.set("mute", "1");
  return `https://www.youtube-nocookie.com/embed/${id}?${q}`;
}

/** Tell an embedded YouTube player to do something (mute / unMute / playVideo / loadVideoById …). */
export function youtubeCommand(frame: HTMLIFrameElement | null, func: string, args: unknown[] = []) {
  frame?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
}

/**
 * A YouTube player that reports when it can't play here. Some team uploads carry
 * league footage whose owner blocks it off YouTube ("contains content from NFL…");
 * the API can't tell us beforehand, but the player says so (onError 101/150) once
 * we ask it to talk (`listening`). `onBlocked` lets the caller drop the clip.
 */
export function YouTubeFrame({
  src,
  title,
  className,
  frameRef,
  onLoad,
  onBlocked,
  onState,
  allow = "autoplay; encrypted-media; picture-in-picture",
  hidden,
}: {
  src: string;
  title: string;
  className?: string;
  frameRef?: (f: HTMLIFrameElement | null) => void;
  onLoad?: () => void;
  onBlocked: () => void;
  /** Player state changes (YouTube's codes: 1 playing, 2 paused, 3 buffering, -1/5 not started). */
  onState?: (state: number) => void;
  allow?: string;
  hidden?: boolean;
}) {
  const own = useRef<HTMLIFrameElement | null>(null);
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  const state = useRef(onState);
  state.current = onState;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!own.current || e.source !== own.current.contentWindow) return;
      try {
        const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (d?.event === "onError") blocked.current();
        else if (d?.event === "onStateChange" && typeof d.info === "number") state.current?.(d.info);
        else if (d?.event === "infoDelivery" && typeof d.info?.playerState === "number") state.current?.(d.info.playerState);
      } catch {
        /* not the player's message */
      }
    };
    window.addEventListener("message", onMsg);
    return () => {
      window.removeEventListener("message", onMsg);
      timers.current.forEach(clearTimeout);
    };
  }, []);
  return (
    <iframe
      ref={(f) => {
        own.current = f;
        frameRef?.(f);
      }}
      src={src}
      title={title}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      allow={allow}
      allowFullScreen={!hidden}
      className={className}
      onLoad={() => {
        // The player starts listening a moment after load; say hello until it does.
        timers.current = [0, 500, 1500, 3000].map((ms) =>
          setTimeout(() => own.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*"), ms)
        );
        onLoad?.();
      }}
    />
  );
}

/** ESPN clip id from a clip page URL ("…/clip?id=48545178" or "…/_/id/50611502/…"). */
function clipId(url: string): string | null {
  return url.match(/[?&/]id[=/](\d+)/)?.[1] ?? null;
}

const mmss = (n: number | null | undefined) =>
  n ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}` : null;

/** Whose clip this is: the team's channel, or "MLB.com" / "NHL.com" / "ESPN.com" from its page. */
const creditOf = (clip: { page: string; credit?: string | null }) =>
  clip.page.includes("youtube.com")
    ? clip.credit ?? "YouTube"
    : clip.page.includes("nhl.com")
      ? "NHL.com"
      : clip.page.includes("mlb.com")
        ? "MLB.com"
        : "ESPN.com";

const SCRIM = "bg-[oklch(0.22_0.02_255/0.75)]";

/**
 * Full-screen viewer for a list of media: the big photo with its caption, or ESPN's
 * own embedded player for a live clip (ESPN's licensing still applies). ←/→ step
 * through the list, Esc closes.
 */
function MediaViewer({ items, index, onClose }: { items: MediaItem[]; index: number; onClose: () => void }) {
  const [i, setI] = useState(index);
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const item = items[i];
  const step = useCallback((d: number) => setI((p) => (p + d + items.length) % items.length), [items.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && items.length > 1) step(1);
      else if (e.key === "ArrowLeft" && items.length > 1) step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step, items.length]);

  const id = item.video ? clipId(item.video.url) : null;
  const clip = item.clip ?? null;
  const yt = youtubeId(clip?.embed);

  return createPortal(
    <div
      data-wrapped-modal
      role="dialog"
      aria-modal="true"
      aria-label={item.caption ?? "Photo"}
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[oklch(0.16_0.02_255/0.88)] p-4"
      onClick={onClose}
    >
      <div className={`w-full ${clip?.vertical ? "max-w-[min(24rem,calc(75svh*0.5625))]" : "max-w-2xl"}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between gap-3 text-white">
          <span className="tnum text-xs text-white/70">
            {item.date}
            {items.length > 1 && ` · ${i + 1}/${items.length}`}
          </span>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-white/10" autoFocus>
            <X size={18} />
          </button>
        </div>

        <div className="relative overflow-hidden rounded-lg bg-black">
          {clip && (clip.mp4 || clip.hls) ? (
            <ClipVideo
              key={clip.mp4 ?? clip.hls}
              mp4={clip.mp4}
              hls={clip.hls}
              poster={item.src}
              controls
              className="aspect-video w-full bg-black"
            />
          ) : clip?.embed ? (
            <div className={`relative ${clip.vertical ? "aspect-[9/16]" : "aspect-video"}`}>
              {yt && (clip.external || blocked.has(yt)) ? (
                // The owner blocks it off YouTube: the still, and the way to it.
                <>
                  {item.src && (
                    // eslint-disable-next-line @next/next/no-img-element -- clip still
                    <img src={item.src} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
                  )}
                  <a
                    href={clip.page}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm font-semibold text-white"
                  >
                    <span className={`flex h-12 w-12 items-center justify-center rounded-full ${SCRIM}`}>
                      <Play size={20} fill="currentColor" />
                    </span>
                    This one only plays on YouTube
                  </a>
                </>
              ) : yt ? (
                <YouTubeFrame
                  key={clip.embed}
                  src={youtubeSrc(yt, { muted: false })}
                  title={item.caption ?? "Highlight"}
                  allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                  onBlocked={() => setBlocked((b) => new Set(b).add(yt))}
                  className="h-full w-full border-0"
                />
              ) : (
                <iframe
                  key={clip.embed}
                  src={clip.embed}
                  title={item.caption ?? "Highlight"}
                  allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              )}
            </div>
          ) : id ? (
            <div className="aspect-video">
              <iframe
                key={id}
                src={`https://www.espn.com/core/video/iframe/_/id/${id}/endcard/false`}
                title={item.video!.headline}
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
          ) : item.src ? (
            // eslint-disable-next-line @next/next/no-img-element -- ESPN/AP photo
            <img src={item.src} alt={item.caption ?? ""} className="max-h-[70svh] w-full object-contain" />
          ) : null}
          {items.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => step(-1)}
                aria-label="Previous"
                className={`absolute left-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-white ${SCRIM} hover:bg-black`}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                aria-label="Next"
                className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-white ${SCRIM} hover:bg-black`}
              >
                <ChevronRight size={18} />
              </button>
            </>
          )}
        </div>

        {item.caption && <p className="mt-2.5 font-serif text-[1.0625rem] leading-snug text-white">{item.caption}</p>}
        {(item.video || clip) && (
          <a
            href={clip?.page ?? item.video!.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-xs text-white/70 hover:text-white"
          >
            {clip ? (yt ? "Watch on YouTube" : `Watch on ${creditOf(clip)}`) : "Not playing? Open on ESPN"} <ExternalLink size={12} />
          </a>
        )}
        <p className="mt-2 text-[10px] text-white/45">
          {clip ? `Video: ${creditOf(clip).replace(".com", "")}` : "Photos & video: ESPN / AP"}
        </p>
      </div>
    </div>,
    document.body
  );
}

/** A clickable still: ▶ badge (and duration) when it plays as video. */
function Thumb({ item, className, onOpen, playSize = 14 }: { item: MediaItem; className: string; onOpen: () => void; playSize?: number }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={item.video || item.clip ? `Play: ${item.caption ?? item.video?.headline ?? ""}` : `View photo: ${item.caption ?? ""}`}
      className={`group relative block overflow-hidden rounded-md bg-surface-2 ${className}`}
    >
      {item.src && (
        // eslint-disable-next-line @next/next/no-img-element -- ESPN/AP photo
        <img src={item.src} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
      )}
      {(item.video || item.clip) && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className={`flex items-center justify-center rounded-full text-white ${SCRIM}`} style={{ width: playSize * 2.3, height: playSize * 2.3 }}>
            <Play size={playSize} fill="currentColor" />
          </span>
        </span>
      )}
      {(item.video || item.clip) && mmss(item.duration) && (
        <span className={`tnum absolute bottom-1 right-1 rounded px-1 text-[10px] text-white ${SCRIM}`}>{mmss(item.duration)}</span>
      )}
    </button>
  );
}

function useViewer(items: MediaItem[]) {
  const [open, setOpen] = useState<number | null>(null);
  const viewer = open != null ? <MediaViewer items={items} index={open} onClose={() => setOpen(null)} /> : null;
  return { open: setOpen, viewer };
}

/** A single photo (e.g. the moment-of-the-year hero) that opens in the viewer. */
export function HeroPhoto({ item, className = "aspect-[2/1]" }: { item: MediaItem; className?: string }) {
  const { open, viewer } = useViewer([item]);
  return (
    <>
      <Thumb item={item} onOpen={() => open(0)} className={`w-full ${className}`} playSize={16} />
      {viewer}
    </>
  );
}

/** Highlight clips grid ("Watch it again"). */
export function VideoTiles({ items }: { items: MediaItem[] }) {
  const { open, viewer } = useViewer(items);
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {items.map((it, idx) => (
          <div key={idx}>
            <Thumb item={it} onOpen={() => open(idx)} className="aspect-video w-full" />
            <span className="mt-1.5 line-clamp-2 block text-xs font-medium leading-snug text-ink">{it.caption}</span>
            <span className="tnum block text-[11px] text-faint">{it.date}</span>
          </div>
        ))}
      </div>
      {viewer}
    </>
  );
}

/** A pill button that opens one clip in the viewer ("Watch with sound"). */
export function WatchButton({ item, label }: { item: MediaItem; label: string }) {
  const { open, viewer } = useViewer([item]);
  return (
    <>
      <button
        type="button"
        onClick={() => open(0)}
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ink)] px-3.5 py-1.5 text-sm font-semibold text-[var(--bg)] transition-opacity hover:opacity-90"
      >
        <Play size={14} fill="currentColor" /> {label}
      </button>
      {viewer}
    </>
  );
}
