import Link from "next/link";
import { Search, Rss } from "lucide-react";
import { BackLink } from "@/components/BackLink";
import { PageMasthead } from "@/components/PageMasthead";
import { GameLine } from "@/components/GameLine";
import { requireUserId } from "@/lib/session";
import {
  getIncomingRequests,
  getOutgoingRequests,
  getFriends,
  getFriendsFeed,
  searchUsers,
  type UserLite,
  type FeedItem,
} from "@/lib/social";
import { FriendButton, type FriendStatus } from "@/components/FriendButton";

/** Compact relative time, e.g. "now", "5m", "3h", "2d", "1w". */
function relTime(d: Date): string {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

export const dynamic = "force-dynamic";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const userId = await requireUserId();
  const q = (await searchParams).q?.trim() ?? "";

  const [incoming, outgoing, friends, feed, results] = await Promise.all([
    getIncomingRequests(userId),
    getOutgoingRequests(userId),
    getFriends(userId),
    getFriendsFeed(userId),
    q ? searchUsers(q, userId) : Promise.resolve([]),
  ]);
  const outgoingIds = new Set(outgoing.map((u) => u.id));

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="mb-1 flex items-center justify-between">
        <BackLink />
      </div>

      <PageMasthead title="Friends" />

      {/* Search (GET form) */}
      <form method="get" className="mb-6">
        <label className="relative block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            name="q"
            defaultValue={q}
            placeholder="Search username or name…"
            className="w-full rounded-lg border border-border bg-surface py-2.5 pl-9 pr-3 text-sm outline-none focus:border-primary"
          />
        </label>
      </form>

      {q && (
        <Section title={`Results for “${q}”`}>
          {results.length ? (
            results.map((u) => <UserRow key={u.id} user={u} status={u.status} />)
          ) : (
            <Empty>No users match.</Empty>
          )}
        </Section>
      )}

      {incoming.length > 0 && (
        <Section title="Friend requests">
          {incoming.map((u) => <UserRow key={u.id} user={u} status="incoming" />)}
        </Section>
      )}

      <Section title={`Friends (${friends.length})`}>
        {friends.length ? (
          friends.map((u) => <UserRow key={u.id} user={u} status="friends" />)
        ) : (
          <Empty>No friends yet — search above to add some.</Empty>
        )}
      </Section>

      {friends.length > 0 && (
        <Section title="Recent games" icon={<Rss size={15} />}>
          {feed.length ? (
            feed.map((it) => <FeedRow key={`${it.user.id}-${it.game.id}`} item={it} />)
          ) : (
            <Empty>Nothing recent — a friend&apos;s game shows up here when they log one.</Empty>
          )}
        </Section>
      )}

      {outgoing.length > 0 && (
        <Section title="Sent requests">
          {outgoing.map((u) => <UserRow key={u.id} user={u} status="outgoing" />)}
        </Section>
      )}
    </main>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="section-head mb-3">
        <span className="flex shrink-0 items-center gap-2 text-[15px] font-semibold text-ink">
          {icon && <span className="text-faint">{icon}</span>}
          {title}
        </span>
        <span className="rule" />
      </h2>
      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-8 text-center text-sm text-muted">{children}</div>;
}

function FeedRow({ item }: { item: FeedItem }) {
  const name = item.user.username ? `@${item.user.username}` : item.user.name ?? "A friend";
  return (
    <Link
      href={`/games/${item.game.id}`}
      className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-muted">
        {(item.user.username ?? item.user.name ?? "?").slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm">
          <span className="font-medium">{name}</span> <span className="text-muted">attended</span>
        </div>
        <div className="mt-1">
          <GameLine g={item.game} size={20} />
        </div>
      </div>
      <span className="tnum ml-auto shrink-0 text-xs text-faint">{relTime(item.loggedAt)}</span>
    </Link>
  );
}

function UserRow({ user, status }: { user: UserLite; status: FriendStatus }) {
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
        <FriendButton targetId={user.id} status={status} />
      </div>
    </div>
  );
}
