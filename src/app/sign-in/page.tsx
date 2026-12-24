import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import {
  allowedEmailDomain,
  devSignInEnabled,
  guestSignInEnabled,
  oauthConfig,
  safeCallbackUrl,
} from "@/lib/auth/policy";
import { getCurrentUser } from "@/lib/auth/session";
import { signInWithDevEmail, signInWithOAuth } from "./actions";
import GuestButton from "@/components/GuestButton";
import styles from "./sign-in.module.css";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in with your IIM Bangalore account to practise case interviews on Socrates.",
};

function errorMessage(code: string | undefined, domain: string): string | null {
  if (!code) return null;
  if (code === "AccessDenied" || code === "CredentialsSignin") {
    return `Only @${domain} accounts can sign in to Socrates.`;
  }
  if (code === "DevDisabled") {
    return "Local dev sign-in is disabled in production.";
  }
  if (code === "Configuration") {
    return "Sign-in is not configured yet. Contact the pilot administrator.";
  }
  return "Could not complete sign-in. Please try again with your institutional email.";
}

async function SignInCard({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;
  const rawCallback = Array.isArray(params.callbackUrl) ? params.callbackUrl[0] : params.callbackUrl;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  const callbackUrl = safeCallbackUrl(rawCallback);

  const existingUser = await getCurrentUser();
  if (existingUser) redirect(callbackUrl);

  const domain = allowedEmailDomain();
  const oauth = oauthConfig();
  const devMode = devSignInEnabled();
  const error = errorMessage(rawError, domain);
  const providerLabel = oauth?.provider === "google" ? "Google" : "Microsoft";

  return (
    <section className={styles.card} aria-labelledby="sign-in-heading">
      <span className={styles.eyebrow}>{guestSignInEnabled() ? "Public demo" : "IIM Bangalore · Private pilot"}</span>
      <div className={styles.header}>
        <h1 id="sign-in-heading">Sign in to Socrates</h1>
        <p>
          {guestSignInEnabled()
            ? "No account needed. You get a fresh guest account that stays in this browser."
            : <>Use your <strong>@{domain}</strong> credentials to practise case interviews and keep your progress private.</>}
        </p>
      </div>

      {error && (
        <div className={styles.alert} role="alert">
          {error}
        </div>
      )}

      {guestSignInEnabled() && (
        <GuestButton className={styles.submit}>Try the demo as a guest</GuestButton>
      )}

      {oauth ? (
        <form action={signInWithOAuth} className={styles.form}>
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <button type="submit" className={styles.submit}>
            Continue with {providerLabel}
          </button>
        </form>
      ) : devMode ? (
        <>
          <div className={styles.devNotice}>
            <strong>Local development sign-in.</strong> OAuth provider keys are not set, so any{" "}
            <code>@{domain}</code> email signs in without a password. Disabled in production.
          </div>
          <form action={signInWithDevEmail} className={styles.form}>
            <input type="hidden" name="callbackUrl" value={callbackUrl} />
            <label className={styles.field}>
              IIMB email
              <input
                className={styles.input}
                type="email"
                name="email"
                required
                autoComplete="email"
                placeholder={`you@${domain}`}
              />
            </label>
            <button type="submit" className={styles.submit}>
              Continue with IIMB email
            </button>
          </form>
        </>
      ) : !guestSignInEnabled() && (
        <div className={styles.alert} role="alert">
          Sign-in provider is not configured for this environment.
        </div>
      )}

      <p className={styles.domainNote}>
        Your interviews, reports, and preferences are stored under your own account and are not shared with other students.
      </p>
    </section>
  );
}

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <Link href="/" className={styles.brandLink}>
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor">
            <path d="M1 10 16 2l15 8v2H1zm4 4h5v12H5zm9 0h4v12h-4zm8 0h5v12h-5zM2 28h28v2H2z" />
          </svg>
          Socrates
        </Link>
        <Link href="/" className={styles.backLink}>← Back to home</Link>
      </header>
      <main className={styles.center}>
        <Suspense fallback={<section className={styles.card}><p>Loading sign-in…</p></section>}>
          <SignInCard searchParams={searchParams} />
        </Suspense>
      </main>
      <footer className={styles.footer}>
        <Link href="/about">About</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
