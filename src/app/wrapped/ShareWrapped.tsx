"use client";

import { useState } from "react";
import { Check, Share } from "lucide-react";
import { createShareLink } from "@/app/u/[username]/share-actions";

/**
 * "Share my Wrapped" on the last slide. Sends a link to the whole story
 * (/s/<token>/wrapped?year=…), playable by anyone who has it, no account needed.
 *
 * It reuses the profile share token (same opt-in, same revoke): the first share
 * mints it. Phones get the native share sheet; desktop falls back to copying the
 * link. If minting the token costs iOS its user gesture, the clipboard catches
 * it and every later tap opens the sheet directly (see ShareLink for the details).
 */
export function ShareWrapped({
  initialToken,
  year,
  displayName,
}: {
  initialToken: string | null;
  year: number;
  displayName: string;
}) {
  const [token, setToken] = useState(initialToken);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function share() {
    if (busy) return;
    setBusy(true);
    try {
      let t = token;
      if (!t) {
        t = (await createShareLink()).token;
        setToken(t);
      }
      const url = `${window.location.origin}/s/${t}/wrapped?year=${year}`;

      if (navigator.share) {
        try {
          await navigator.share({ title: `${displayName}'s ${year} Wrapped`, text: `My ${year} in the stands.`, url });
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return; // dismissed the sheet
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        /* clipboard blocked: nothing left to try */
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      disabled={busy}
      className="inline-flex items-center gap-2 rounded-full bg-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:opacity-60"
    >
      {copied ? <Check size={16} /> : <Share size={16} />}
      <span aria-live="polite">{copied ? "Link copied" : "Share my Wrapped"}</span>
    </button>
  );
}
