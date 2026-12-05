import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getShareOwner } from "@/lib/share";
import { defaultWrappedYear, getWrapped, getWrappedYears } from "@/lib/wrapped";
import { WrappedShow, voiceFor } from "@/app/wrapped/slides";

// Same rule as the profile share view: on-demand, and notFound() resolves in
// generateMetadata so an unknown token gets a real 404.
export const revalidate = 0;

/**
 * A shared Wrapped: someone's year in review, playable by anyone holding their
 * share token. Unauthenticated (the middleware lets /s/ through). Read-only and in
 * the third person; no private notes (getWrapped uses BASE_GAME_SELECT), no links
 * into the signed-in app, and no stadium buddy (that's another user).
 */

const yearOf = (raw: string | undefined) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 1900 ? n : defaultWrappedYear();
};

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ year?: string }>;
}): Promise<Metadata> {
  const owner = await getShareOwner((await params).token);
  if (!owner) notFound();
  const year = yearOf((await searchParams).year);
  const who = owner.username ? `@${owner.username}` : (owner.name ?? "A fan");
  return {
    title: `${who}'s ${year} Wrapped · Attended`,
    description: `${who}'s ${year} in the stands: every game, every moment.`,
    robots: { index: false, follow: false },
  };
}

export default async function SharedWrappedPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { token } = await params;
  const owner = await getShareOwner(token);
  if (!owner) notFound();
  const year = yearOf((await searchParams).year);
  const [w, years] = await Promise.all([getWrapped(owner.id, year), getWrappedYears(owner.id)]);

  return (
    <WrappedShow
      w={w}
      v={voiceFor({ shared: true, username: owner.username, name: owner.name, shareToken: token })}
      years={years}
      yearHref={(y) => `/s/${token}/wrapped?year=${y}`}
      closeHref={`/s/${token}`}
    />
  );
}
