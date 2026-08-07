import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { friendStatus, getFriendsOf, type SearchResult } from "@/lib/social";
import { FriendButton } from "@/components/FriendButton";
import { BackLink } from "@/components/BackLink";
import { PageMasthead } from "@/components/PageMasthead";

export const dynamic = "force-dynamic";

export default async function FriendFriendsPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const viewerId = await requireUserId();

  const target = await prisma.user.findUnique({
    where: { username: username.toLowerCase() },
    select: { id: true, username: true, name: true },
  });
  if (!target) notFound();

  // A friends list is visible ONLY to accepted friends (or the user themselves) —
  // never to non-friends, and the public share page never routes here.
  const status = await friendStatus(viewerId, target.id);
  if (status !== "self" && status !== "friends") notFound();

  const friends = await getFriendsOf(target.id, viewerId);
  const display = target.username ? `@${target.username}` : target.name ?? "User";

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="mb-1">
        <BackLink fallback={`/u/${target.username}`} />
      </div>

      <PageMasthead title={`${display}'s friends`} className="mb-6 mt-4" />

      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
        {friends.length ? (
          friends.map((u) => <FriendRow key={u.id} user={u} />)
        ) : (
          <div className="px-4 py-8 text-center text-sm text-muted">No friends to show.</div>
        )}
      </div>
    </main>
  );
}

function FriendRow({ user }: { user: SearchResult }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-muted">
        {(user.username ?? user.name ?? "?").slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0">
        {user.username ? (
          <Link href={`/u/${user.username}`} className="font-medium hover:text-primary">
            @{user.username}
          </Link>
        ) : (
          <span className="font-medium">{user.name ?? "User"}</span>
        )}
        {user.name && user.username && <div className="truncate text-xs text-muted">{user.name}</div>}
      </div>
      <div className="ml-auto">
        <FriendButton targetId={user.id} status={user.status} />
      </div>
    </div>
  );
}
