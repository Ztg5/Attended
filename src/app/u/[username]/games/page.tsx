import { notFound } from "next/navigation";
import { requireUserId } from "@/lib/session";
import { getUserGamesView } from "@/lib/social";
import { BackLink } from "@/components/BackLink";
import { PageMasthead } from "@/components/PageMasthead";
import { GameLog } from "@/app/games/GameLog";

export const dynamic = "force-dynamic";

/** Every game a friend has attended. Friends (and self) only; never their notes. */
export default async function UserGamesPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const viewerId = await requireUserId();
  const view = await getUserGamesView(viewerId, username.toLowerCase());
  if (!view) notFound(); // no such user, or not friends

  const display = view.target.username ? `@${view.target.username}` : view.target.name ?? "User";
  const leagues = [...new Set(view.games.map((g) => g.leagueCode))].sort();

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-1 flex items-center justify-between">
        <BackLink fallback={`/u/${view.target.username}`} />
      </div>

      <PageMasthead title={view.status === "self" ? "Your games" : `${display}'s games`} />

      {view.games.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface px-4 py-10 text-center text-sm text-muted">
          {display} hasn&apos;t logged a game yet.
        </div>
      ) : (
        <GameLog games={view.games} leagues={leagues} readOnly />
      )}
    </main>
  );
}
