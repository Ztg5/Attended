"use client";

import { MapPin, Scissors, Sparkles, Ticket as TicketIcon, Trophy, Timer } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import type { TicketMilestone } from "@/lib/ticket-stats";

export interface TicketTeam {
  name: string;
  abbreviation: string;
  logoUrl: string | null;
  color?: string | null;
}

export interface TicketGame {
  league: string;
  date: string; // YYYY-MM-DD (local game date)
  venueName: string | null;
  away: TicketTeam | null;
  home: TicketTeam | null;
  awayScore: number | null;
  homeScore: number | null;
  isPostseason?: boolean;
  postseasonRound?: string | null;
  overtimeLabel?: string | null;
}

/**
 * ready    → stub attached; tapping it (or the parent's button) tears it off
 * tearing  → stub falls away while the save runs
 * stamped  → saved: ADMITTED stamp lands and the final score is printed
 */
export type TicketPhase = "ready" | "tearing" | "stamped";

function hex(color: string | null | undefined): string | null {
  if (!color) return null;
  const c = color.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(c) ? `#${c}` : null;
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2025-11-02" → "Sun · Nov 2, 2025" (UTC so the stored local date never shifts). */
export function ticketDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${DOW[d.getUTCDay()]} · ${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

const serialText = (n: number | null | undefined) => (n ? String(n).padStart(4, "0") : "····");

/** A small vibration on phones that support it — the tear and the stamp land physically. */
export function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}

export function Ticket({
  game,
  phase,
  serial,
  onTear,
  stampLabel = "Admitted",
  compact = false,
  className = "",
  style,
}: {
  game: TicketGame;
  phase: TicketPhase;
  serial?: number | null;
  onTear?: () => void;
  stampLabel?: string;
  compact?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const accent = hex(game.home?.color) ?? hex(game.away?.color);
  const showScore = phase === "stamped";
  const logo = compact ? 26 : 40;
  const fmt = (n: number | null) => (typeof n === "number" && Number.isFinite(n) ? n : "–");
  const homeWon =
    showScore && game.homeScore != null && game.awayScore != null ? game.homeScore > game.awayScore : null;

  const side = (team: TicketTeam | null, score: number | null, won: boolean | null) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <TeamLogo url={team?.logoUrl ?? null} alt={team?.name ?? "team"} size={logo} ringColor={team?.color ?? null} />
      <div className="min-w-0">
        <div className={`truncate font-semibold tracking-tight ${compact ? "text-sm" : "text-lg"}`}>
          {team?.abbreviation ?? "—"}
        </div>
        {!compact && <div className="truncate text-xs text-muted">{team?.name ?? ""}</div>}
      </div>
      <span
        className={`tnum ml-auto pl-1 font-semibold ${compact ? "text-lg" : "text-3xl"} ${
          showScore ? "ticket-score" : "invisible"
        } ${won === false ? "text-muted" : "text-ink"}`}
        aria-hidden={!showScore}
      >
        {fmt(score)}
      </span>
    </div>
  );

  return (
    <div className={`ticket flex ${className}`} data-phase={phase} style={style}>
      {/* --- body --- */}
      <div
        className={`ticket-body relative min-w-0 flex-1 overflow-hidden border border-r-2 bg-surface ${
          compact ? "px-3 py-2.5" : "px-4 py-4 sm:px-5"
        }`}
      >
        {/* team color keyline: a data accent, never a fill */}
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[3px]"
          style={{ background: accent ?? "var(--border)" }}
        />

        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span className="tnum font-semibold text-ink">{game.league}</span>
          <span aria-hidden="true">·</span>
          <span>Admit one</span>
          {game.isPostseason && (
            <span className="ml-auto inline-flex items-center gap-1 font-medium" style={{ color: "var(--on-gold)" }}>
              <Trophy size={12} style={{ color: "var(--gold)" }} /> {game.postseasonRound ?? "Playoffs"}
            </span>
          )}
        </div>

        <div className={`grid ${compact ? "mt-2 gap-1.5" : "mt-3 gap-2.5"}`}>
          {side(game.away, game.awayScore, homeWon === null ? null : !homeWon)}
          {side(game.home, game.homeScore, homeWon)}
        </div>

        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-dashed text-xs text-muted ${
            compact ? "mt-2 pt-1.5" : "mt-4 pt-2.5"
          }`}
        >
          <span className="tnum text-ink">{ticketDate(game.date)}</span>
          {game.venueName && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin size={12} className="shrink-0" />
              <span className="truncate">{game.venueName}</span>
            </span>
          )}
          {showScore && game.overtimeLabel && (
            <span className="inline-flex items-center gap-1">
              <Timer size={12} /> {game.overtimeLabel}
            </span>
          )}
        </div>

        {phase === "stamped" && (
          <div
            className={`ticket-stamp pointer-events-none absolute ${compact ? "bottom-1.5 right-3" : "bottom-3 right-4 sm:right-6"}`}
            aria-hidden="true"
          >
            <span className={`tnum block font-bold uppercase ${compact ? "text-[10px]" : "text-sm"}`}>{stampLabel}</span>
            {!compact && <span className="tnum block text-[10px] font-medium">No. {serialText(serial)}</span>}
          </div>
        )}
      </div>

      {/* --- stub: tears off along the perforation --- */}
      <button
        type="button"
        onClick={phase === "ready" ? onTear : undefined}
        disabled={phase !== "ready" || !onTear}
        aria-label={phase === "ready" ? "Tear the ticket to log this game" : "Ticket stub"}
        className={`ticket-stub group flex shrink-0 flex-col items-center justify-center gap-1 border border-l-0 bg-surface text-center ${
          compact ? "w-14 px-1" : "w-[5.5rem] px-2"
        } ${phase === "ready" && onTear ? "cursor-pointer hover:bg-surface-2" : "cursor-default"}`}
      >
        <span className="text-[10px] text-muted">No.</span>
        <span className={`tnum font-semibold ${compact ? "text-xs" : "text-base"}`}>{serialText(serial)}</span>
        {!compact && phase === "ready" && onTear && (
          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-primary">
            <Scissors size={11} className="ticket-snip" /> Tear
          </span>
        )}
      </button>
    </div>
  );
}

const ICON: Record<TicketMilestone["kind"], React.ReactNode> = {
  round: <Trophy size={15} style={{ color: "var(--gold)" }} />,
  playoff: <Trophy size={15} style={{ color: "var(--gold)" }} />,
  league: <TicketIcon size={15} className="text-ink" />,
  venue: <MapPin size={15} className="text-ink" />,
  team: <Sparkles size={15} className="text-ink" />,
};

/** What this ticket added to the collection — lands in order after the stamp. */
export function TicketMilestones({ milestones, delay = 0 }: { milestones: TicketMilestone[]; delay?: number }) {
  if (milestones.length === 0) return null;
  return (
    <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-bg">
      {milestones.map((m, i) => (
        <li
          key={m.kind + m.label}
          className="ticket-rise flex items-center gap-3 px-4 py-2.5"
          style={{ "--i": i, "--d": `${delay}ms` } as React.CSSProperties}
        >
          <span className="shrink-0">{ICON[m.kind]}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{m.label}</span>
            {m.detail && <span className="block truncate text-xs text-muted">{m.detail}</span>}
          </span>
          {m.logos && m.logos.length > 0 && (
            <span className="flex shrink-0 -space-x-1.5">
              {m.logos.slice(0, 4).map((l, j) => (
                <span key={l.alt} className="colorize-in" style={{ "--i": i + j } as React.CSSProperties}>
                  <TeamLogo url={l.url} alt={l.alt} size={20} />
                </span>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
