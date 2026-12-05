import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { defaultWrappedYear, getWrapped, getWrappedYears } from "@/lib/wrapped";
import { WrappedShow, voiceFor } from "./slides";

export const dynamic = "force-dynamic";

export default async function WrappedPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const userId = await requireUserId();
  const sp = await searchParams;
  const asked = Number(sp.year);
  const year = Number.isInteger(asked) && asked > 1900 ? asked : defaultWrappedYear();

  const [w, years, me] = await Promise.all([
    getWrapped(userId, year),
    getWrappedYears(userId),
    prisma.user.findUnique({ where: { id: userId }, select: { username: true, name: true, shareToken: true } }),
  ]);

  return (
    <WrappedShow
      w={w}
      v={voiceFor({ shared: false, username: me?.username ?? null, name: me?.name ?? null, shareToken: me?.shareToken ?? null })}
      years={years}
      yearHref={(y) => `/wrapped?year=${y}`}
      closeHref="/"
    />
  );
}
