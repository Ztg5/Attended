"use client";

import { useState } from "react";
import { Search, CalendarRange } from "lucide-react";
import { LogForm } from "./LogForm";
import { ScheduleForm } from "../schedule/ScheduleForm";
import type { ScheduleTeamOpt } from "../schedule/page";

export type Mode = "single" | "schedule";

/**
 * Two ways to add games. The season batch-add leads — for most people (especially a
 * new account backfilling their history) checking games off a schedule is far faster
 * than logging them one at a time, so it's first and selected by default.
 */
export function LogTabs({
  teamsByLeague,
  initialMode = "schedule",
  attendedCount = 0,
}: {
  teamsByLeague: Record<string, ScheduleTeamOpt[]>;
  initialMode?: Mode;
  attendedCount?: number;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);

  return (
    <div>
      <div role="radiogroup" aria-label="How to add games" className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <OptionCard
          active={mode === "schedule"}
          onClick={() => setMode("schedule")}
          icon={<CalendarRange size={16} />}
          title="A whole season"
          desc="The fast way — pick a team and check off every game you were at, right from its schedule."
        />
        <OptionCard
          active={mode === "single"}
          onClick={() => setMode("single")}
          icon={<Search size={16} />}
          title="One game"
          desc="Know the date? Add a single game and we'll pull the matchup and result."
        />
      </div>

      {mode === "schedule" ? (
        <ScheduleForm teamsByLeague={teamsByLeague} attendedCount={attendedCount} />
      ) : (
        <LogForm teamsByLeague={teamsByLeague} attendedCount={attendedCount} />
      )}
    </div>
  );
}

function OptionCard({
  active,
  onClick,
  icon,
  title,
  desc,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`group flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
        active
          ? "border-primary bg-primary-weak ring-1 ring-primary"
          : "border-border bg-surface hover:border-primary hover:bg-surface-2"
      }`}
    >
      {/* Radio dot — the "pick one" affordance that makes these read as selectable. */}
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
          active ? "border-primary" : "border-muted group-hover:border-primary"
        }`}
      >
        {active && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
      </span>
      <span className="min-w-0">
        <span className={`flex items-center gap-2 text-sm font-semibold ${active ? "text-primary" : "text-ink"}`}>
          {icon}
          {title}
        </span>
        <span className="mt-1 block text-xs text-muted">{desc}</span>
      </span>
    </button>
  );
}
