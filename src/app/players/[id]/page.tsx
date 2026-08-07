import { notFound } from "next/navigation";
import { getPlayerDetail } from "@/lib/players";
import { requireUserId } from "@/lib/session";
import { PlayerDetailView } from "@/components/PlayerDetailView";

export const dynamic = "force-dynamic";

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const playerId = Number(id);
  if (!Number.isFinite(playerId)) notFound();

  const userId = await requireUserId();
  const p = await getPlayerDetail(playerId, userId);
  if (!p) notFound();

  return <PlayerDetailView p={p} backHref="/players" />;
}
