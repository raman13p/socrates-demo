import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import {
  authorizeDevEmail,
  authSecret,
  canSignIn,
  devSignInEnabled,
  guestSignInEnabled,
  newGuest,
  normalizeEmail,
  oauthConfig,
  sessionTrusted,
  userIdFromEmail,
} from "./lib/auth/policy";
import { migrateLegacyData } from "./lib/storage/user";

function buildAuthConfig(): NextAuthConfig {
  const providers: NextAuthConfig["providers"] = [];
  const oauth = oauthConfig();

  if (oauth?.provider === "microsoft-entra-id") {
    providers.push(
      MicrosoftEntraID({
        clientId: oauth.clientId,
        clientSecret: oauth.clientSecret,
        issuer: `https://login.microsoftonline.com/${oauth.tenantId}/v2.0`,
      }),
    );
  } else if (oauth?.provider === "google") {
    providers.push(
      Google({
        clientId: oauth.clientId,
        clientSecret: oauth.clientSecret,
      }),
    );
  }

  if (devSignInEnabled()) {
    providers.push(
      Credentials({
        id: "dev",
        name: "IIMB Dev Sign-In",
        credentials: {
          email: { label: "IIMB Email", type: "email" },
        },
        authorize(credentials) {
          return authorizeDevEmail(credentials?.email);
        },
      }),
    );
  }

  if (guestSignInEnabled()) {
    providers.push(Credentials({ id: "guest", name: "Guest", credentials: {}, authorize: () => newGuest() }));
  }

  return {
    providers,
    session: { strategy: "jwt" },
    trustHost: true,
    secret: authSecret(),
    pages: {
      signIn: "/sign-in",
      error: "/sign-in",
    },
    callbacks: {
      signIn({ user, account, profile }) {
        const email =
          (typeof profile?.email === "string" ? profile.email : undefined) ??
          user.email ??
          undefined;
        const emailVerified =
          typeof profile?.email_verified === "boolean" ? profile.email_verified : null;
        if (!canSignIn({ provider: account?.provider, email, emailVerified })) {
          return false;
        }
        const normalized = normalizeEmail(email);
        if (normalized) {
          try {
            migrateLegacyData(userIdFromEmail(normalized));
          } catch {
            // Never block sign-in if a legacy file cannot be moved.
            console.warn("Could not migrate legacy local data on sign-in");
          }
        }
        return true;
      },
      jwt({ token, user, profile, account }) {
        if (account) token.provider = account.provider;
        if (!sessionTrusted(token.provider)) return null;
        const rawEmail =
          (typeof profile?.email === "string" ? profile.email : undefined) ??
          user?.email ??
          token.email;
        const normalized = normalizeEmail(rawEmail);
        if (normalized) {
          token.email = normalized;
          token.uid = userIdFromEmail(normalized);
        }
        return token;
      },
      session({ session, token }) {
        if (session.user) {
          if (typeof token.uid === "string") session.user.id = token.uid;
          if (typeof token.email === "string") session.user.email = token.email;
        }
        return session;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => buildAuthConfig());
