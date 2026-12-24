"use server";

import "server-only";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { getCurrentUser } from "@/lib/auth/session";
import {
  allowedEmailDomain,
  devSignInEnabled,
  guestSignInEnabled,
  isAllowedEmail,
  normalizeEmail,
  oauthConfig,
  safeCallbackUrl,
} from "@/lib/auth/policy";

export async function signInWithOAuth(formData: FormData) {
  const oauth = oauthConfig();
  if (!oauth) redirect("/sign-in?error=Configuration");
  const redirectTo = safeCallbackUrl(String(formData.get("callbackUrl") ?? ""));
  await signIn(oauth.provider, { redirectTo });
}

export async function signInAsGuest() {
  if (!guestSignInEnabled()) redirect("/sign-in");
  // Going back to the front page keeps the guest's earlier interviews.
  if (await getCurrentUser()) redirect("/dashboard");
  await signIn("guest", { redirectTo: "/dashboard" });
}

export async function signInWithDevEmail(formData: FormData) {
  if (!devSignInEnabled()) redirect("/sign-in?error=DevDisabled");
  const redirectTo = safeCallbackUrl(String(formData.get("callbackUrl") ?? ""));
  const email = normalizeEmail(formData.get("email"));
  if (!email || !isAllowedEmail(email, allowedEmailDomain())) {
    redirect(`/sign-in?error=AccessDenied&callbackUrl=${encodeURIComponent(redirectTo)}`);
  }
  try {
    await signIn("dev", { email, redirectTo });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(`/sign-in?error=${encodeURIComponent(error.type)}&callbackUrl=${encodeURIComponent(redirectTo)}`);
    }
    throw error;
  }
}
