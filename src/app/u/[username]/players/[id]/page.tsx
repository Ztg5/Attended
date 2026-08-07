import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { friendStatus } from "@/lib/social";
import { getPlayerDetail } from "@/lib/players";
import { PlayerDetailView } from "@/components/PlayerDetailView";

export const dynamic = "force-dynamic";

export default async function FriendPlayerPage({
  params,
}: {
  params: Promise<{ username: string; id: string }>;
}) {
  const { username, id } = await params;
  const playerId = Number(id);
  if (!Number.isFinite(playerId)) notFound();

  const viewerId = await requireUserId();
  const target = await prisma.user.findUnique({
    where: { username: username.toLowerCase() },
    select: { id: true, username: true, name: true },
  });
  if (!target) notFound();

  // Only friends (or the user themselves) can see someone's player history.
  const status = await friendStatus(viewerId, target.id);
  if (status !== "self" && status !== "friends") notFound();

  // Scoped to the profile owner — their games, their stat lines with this player.
  const p = await getPlayerDetail(playerId, target.id);
  if (!p) notFound();

  const display = target.username ? `@${target.username}` : target.name ?? "User";

  return (
    <PlayerDetailView p={p} backHref={`/u/${target.username}/players`} subject={display} />
  );
}
