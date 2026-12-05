"use client";

import { useState, useTransition } from "react";
import { Search, Check, ArrowLeft, AlertTriangle, PlusCircle, Scissors } from "lucide-react";
import { TeamPicker, type TeamOpt } from "@/components/TeamPicker";
import { Button, ButtonLink } from "@/components/Button";
import { Ticket, TicketMilestones, buzz, type TicketGame, type TicketPhase } from "@/components/Ticket";
import type { TicketStats } from "@/lib/ticket-stats";
import { previewMatch, saveLoggedGame, type PreviewResult } from "./actions";

const LEAGUES = ["NFL", "MLB", "NBA", "NHL"] as const;
const today = () => new Date().toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Long enough for the stub to finish falling before the stamp lands. */
const TEAR_MS = 640;

export function LogForm({
  teamsByLeague,
  attendedCount = 0,
}: {
  teamsByLeague: Record<string, TeamOpt[]>;
  attendedCount?: number;
}) {
  const [league, setLeague] = useState<string>("NFL");
  const [homeId, setHomeId] = useState<number | null>(null);
  const [date, setDate] = useState(today());

  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [note, setNote] = useState("");
  const [savedId, setSavedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [phase, setPhase] = useState<TicketPhase>("ready");
  const [ticket, setTicket] = useState<TicketStats | null>(null);
  // The number printed on the stub: your next game. Advances with each one logged.
  const [count, setCount] = useState(attendedCount);

  const teams = teamsByLeague[league] ?? [];
  const canFind = homeId && date;

  function resetLeague(l: string) {
    setLeague(l);
    setHomeId(null);
    setPreview(null);
    setError(null);
  }

  function find() {
    setError(null);
    start(async () => {
      const r = await previewMatch(league, homeId!, date);
      setPreview(r);
    });
  }

  function save(asReview: boolean) {
    setError(null);
    start(async () => {
      const r = await saveLoggedGame(league, homeId!, date, note, asReview);
      if (r.ok) setSavedId(r.gameId ?? null);
      else setError(r.message);
    });
  }

  /** Tear the stub: the save runs while it falls, then the stamp lands. */
  function tear() {
    if (phase !== "ready") return;
    setError(null);
    setPhase("tearing");
    buzz(12);
    start(async () => {
      const [r] = await Promise.all([saveLoggedGame(league, homeId!, date, note, false), sleep(TEAR_MS)]);
      if (r.ok) {
        setSavedId(r.gameId ?? null);
        setTicket(r.ticket ?? null);
        if (r.ticket) setCount(r.ticket.gameNumber);
        setPhase("stamped");
        buzz([8, 60, 16]);
      } else {
        setPhase("ready");
        setError(r.message);
      }
    });
  }

  function reset() {
    setPhase("ready");
    setTicket(null);
    setPreview(null);
    setNote("");
    setSavedId(null);
    setError(null);
    setHomeId(null);
    setDate(today());
  }

  // --- success state (saved-for-review path; a matched game stays on its ticket) ---
  if (savedId && phase !== "stamped") {
    return (
      <div className="rounded-lg border border-border bg-surface px-5 py-10 text-center">
        <Check size={32} className="mx-auto mb-3" style={{ color: "var(--win)" }} />
        <p className="font-medium">Game logged.</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="primary" onClick={reset}>
            <PlusCircle size={15} /> Log another
          </Button>
          <ButtonLink href="/games" variant="secondary">
            View game log
          </ButtonLink>
        </div>
      </div>
    );
  }

  // --- confirm step: the game as a ticket — tear the stub to log it ---
  if (preview && preview.verdict === "matched" && preview.match) {
    const dup = Boolean(preview.duplicateGameId);
    const stamped = phase === "stamped";
    return (
      <div>
        <MatchedTicket
          game={toTicketGame(league, preview.match)}
          duplicate={dup}
          phase={dup ? "stamped" : phase}
          serial={dup ? null : stamped ? count : count + 1}
          onTear={tear}
          note={note}
          setNote={setNote}
          ticket={ticket}
        />

        {error && <p className="mt-3 text-sm" style={{ color: "var(--loss)" }}>{error}</p>}

        <div className="mt-5 flex items-center gap-2">
          {stamped ? (
            <>
              <Button variant="primary" size="lg" onClick={reset}>
                <PlusCircle size={15} /> Log another
              </Button>
              <ButtonLink href={savedId ? `/games/${savedId}` : "/games"} variant="secondary" size="lg" className="ml-auto">
                View game
              </ButtonLink>
            </>
          ) : (
            <>
              <Button variant="secondary" size="lg" onClick={() => setPreview(null)} disabled={pending}>
                <ArrowLeft size={15} /> Back
              </Button>
              {dup ? (
                <ButtonLink href={`/games/${preview.duplicateGameId}`} variant="secondary" size="lg" className="ml-auto">
                  View existing
                </ButtonLink>
              ) : (
                <Button variant="primary" size="lg" className="ml-auto" onClick={tear} disabled={phase !== "ready"}>
                  <Scissors size={15} /> {phase === "tearing" ? "Checking you in…" : "Tear ticket"}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // --- confirm step: no ESPN match — save it for review ---
  if (preview) {
    return (
      <div className="rounded-lg border border-border bg-surface">
        <div className="px-5 py-6">
          <div className="mb-2 flex items-center gap-2 font-medium" style={{ color: "var(--review)" }}>
            <AlertTriangle size={18} /> Couldn&apos;t confirm this game on ESPN
          </div>
          <ul className="mb-4 list-inside list-disc text-sm text-muted">
            {preview.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          <label className="mb-1.5 block text-xs font-medium text-muted">Note (optional)</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="note w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-primary"
          />
        </div>

        {error && <p className="px-5 text-sm" style={{ color: "var(--loss)" }}>{error}</p>}

        <div className="flex items-center gap-2 border-t border-border px-5 py-3">
          <Button variant="secondary" onClick={() => setPreview(null)} disabled={pending}>
            <ArrowLeft size={15} /> Back
          </Button>
          <Button variant="secondary" className="ml-auto" onClick={() => save(true)} disabled={pending}>
            Save anyway for review
          </Button>
        </div>
      </div>
    );
  }

  // --- details step ---
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5">
      <div>
        <span className="mb-1.5 block text-xs font-medium text-muted">League</span>
        <div className="flex gap-1 rounded-lg border border-border bg-bg p-1">
          {LEAGUES.map((l) => (
            <button
              key={l}
              onClick={() => resetLeague(l)}
              className={`flex-1 rounded px-2 py-1.5 text-sm font-medium transition-colors ${
                league === l ? "bg-primary text-on-primary" : "text-muted hover:text-ink"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <TeamPicker label="Home team" teams={teams} value={homeId} onChange={setHomeId} />

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">Date</span>
        <input
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
          className="tnum h-11 rounded-lg border border-border bg-bg px-3 text-sm outline-none focus:border-primary"
        />
      </label>

      {error && <p className="text-sm" style={{ color: "var(--loss)" }}>{error}</p>}

      <Button variant="primary" size="lg" onClick={find} disabled={!canFind || pending} className="w-full">
        <Search size={16} /> {pending ? "Finding…" : "Find game"}
      </Button>
    </div>
  );
}

function toTicketGame(league: string, m: NonNullable<PreviewResult["match"]>): TicketGame {
  return {
    league,
    date: m.date,
    venueName: m.venueName,
    away: m.awayTeam,
    home: m.homeTeam,
    awayScore: m.awayScore,
    homeScore: m.homeScore,
    isPostseason: m.isPostseason,
    postseasonRound: m.postseasonRound,
    overtimeLabel: m.wentToOvertime ? (league === "MLB" ? "Extra innings" : "OT") : null,
  };
}

function MatchedTicket({
  game,
  duplicate,
  phase,
  serial,
  onTear,
  note,
  setNote,
  ticket,
}: {
  game: TicketGame;
  duplicate: boolean;
  phase: TicketPhase;
  serial: number | null;
  onTear: () => void;
  note: string;
  setNote: (v: string) => void;
  ticket: TicketStats | null;
}) {
  const stamped = phase === "stamped" && !duplicate;
  return (
    <div>
      <p className="mb-3 text-sm text-muted" aria-live="polite">
        {duplicate ? (
          <span className="inline-flex items-center gap-1.5" style={{ color: "var(--loss)" }}>
            <AlertTriangle size={15} /> You&apos;ve already logged this game.
          </span>
        ) : stamped ? (
          <span className="font-medium text-ink">
            {ticket ? <>Game No. <span className="tnum">{ticket.gameNumber}</span> is in the books.</> : "Game logged."}
          </span>
        ) : phase === "tearing" ? (
          "Checking you in…"
        ) : (
          "Is this the game? Tear the stub to log it."
        )}
      </p>

      <Ticket
        game={game}
        phase={phase}
        serial={serial}
        onTear={duplicate ? undefined : onTear}
        stampLabel={duplicate ? "Logged" : "Admitted"}
      />

      {stamped ? (
        <>
          {note.trim() && <p className="note ticket-rise mt-4 px-1 text-[0.9375rem] leading-relaxed">{note.trim()}</p>}
          {ticket && <TicketMilestones milestones={ticket.milestones} delay={note.trim() ? 110 : 0} />}
        </>
      ) : (
        !duplicate && (
          <div className="mt-4">
            <label htmlFor="log-note" className="mb-1.5 block text-xs font-medium text-muted">
              Note (the memory)
            </label>
            <textarea
              id="log-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              disabled={phase !== "ready"}
              placeholder="Who you went with, what happened, how it felt…"
              className="note w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 text-sm leading-relaxed outline-none focus:border-primary disabled:opacity-60"
            />
          </div>
        )
      )}
    </div>
  );
}
