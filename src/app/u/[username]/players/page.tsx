import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { friendStatus } from "@/lib/social";
import { getPlayersList } from "@/lib/players";
import { BackLink } from "@/components/BackLink";
import { PageMasthead } from "@/components/PageMasthead";
import { PlayersGrid } from "@/app/players/PlayersGrid";

export const dynamic = "force-dynamic";

export default async function FriendPlayersPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const viewerId = await requireUserId();

  const target = await prisma.user.findUnique({
    where: { username: username.toLowerCase() },
    select: { id: true, username: true, name: true },
  });
  if (!target) notFound();

  // Only friends (or the user themselves) can see who someone has seen.
  const status = await friendStatus(viewerId, target.id);
  if (status !== "self" && status !== "friends") notFound();

  const players = await getPlayersList(target.id);
  const display = target.username ? `@${target.username}` : target.name ?? "User";

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-1">
        <BackLink fallback={`/u/${target.username}`} />
      </div>

      <PageMasthead title={`Players ${display} has seen`} className="mb-6 mt-4" />

      <PlayersGrid players={players} hrefBase={`/u/${target.username}/players`} />
    </main>
  );
}
