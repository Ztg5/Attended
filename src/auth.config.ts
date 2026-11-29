import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";

/**
 * Edge-safe base config. Imported by BOTH the middleware (runs on the edge, so it
 * must not pull in Prisma/Node APIs) and the full server config in `auth.ts`.
 * Google reads AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET from the environment.
 *
 * allowDangerousEmailAccountLinking: the owner's User row is pre-created (by the
 * migration) with no linked Account. Google verifies email ownership and signup is
 * invite-gated, so linking the Google login to that existing row by email is safe.
 */
export const authConfig = {
  pages: { signIn: "/sign-in" },
  providers: [
    Google({
      allowDangerousEmailAccountLinking: true,
      // Google's discovery doc now advertises
      // `authorization_response_iss_parameter_supported: true`, but its redirect
      // back often omits `iss`. With discovery, oauth4webapi then rejects every
      // callback ('response parameter "iss" (issuer) missing' → error=Configuration).
      // Explicit endpoints make Auth.js skip discovery in the callback; the ID token
      // is still validated against issuer https://accounts.google.com, and
      // state + PKCE checks still apply.
      token: "https://oauth2.googleapis.com/token",
      userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
    }),
  ],
  callbacks: {
    // Gate every route behind a session. The matcher already excludes /sign-in,
    // the auth API, and static assets, so anything reaching here needs a user.
    authorized({ auth }) {
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;
