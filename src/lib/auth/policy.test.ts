import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedEmailDomain,
  authorizeDevEmail,
  canSignIn,
  devSignInEnabled,
  guardRequest,
  guestSignInEnabled,
  isAllowedEmail,
  isPublicPath,
  mayUseSite,
  newGuest,
  oauthConfig,
  safeCallbackUrl,
  sessionTrusted,
  userIdFromEmail,
} from "./policy";

test("domain allow-list accepts institutional emails and rejects other domains or missing emails", () => {
  assert.equal(allowedEmailDomain({}), "iimb.ac.in");
  assert.equal(isAllowedEmail("student@iimb.ac.in"), true);
  assert.equal(isAllowedEmail("  Student.Name@IIMB.AC.IN  "), true);
  assert.equal(isAllowedEmail("student@gmail.com"), false);
  assert.equal(isAllowedEmail("student@evil-iimb.ac.in"), false);
  assert.equal(isAllowedEmail("student@iimb.ac.in.evil.com"), false);
  assert.equal(isAllowedEmail("@iimb.ac.in"), false);
  assert.equal(isAllowedEmail(""), false);
  assert.equal(isAllowedEmail(null), false);
  assert.equal(isAllowedEmail(undefined), false);

  const customDomain = allowedEmailDomain({ ALLOWED_EMAIL_DOMAIN: "example.edu" });
  assert.equal(customDomain, "example.edu");
  assert.equal(isAllowedEmail("a@example.edu", customDomain), true);
  assert.equal(isAllowedEmail("a@iimb.ac.in", customDomain), false);
});

test("dev sign-in works without keys outside production and is always blocked in production", () => {
  const devEnv = { NODE_ENV: "development" };
  assert.equal(devSignInEnabled(devEnv), true);
  const authorized = authorizeDevEmail("  Asha.Rao@IIMB.AC.IN ", devEnv);
  assert.ok(authorized);
  assert.equal(authorized.email, "asha.rao@iimb.ac.in");
  assert.equal(authorized.id, userIdFromEmail("asha.rao@iimb.ac.in"));
  assert.equal(authorizeDevEmail("outsider@gmail.com", devEnv), null);
  assert.equal(authorizeDevEmail("", devEnv), null);

  const prodNoKeys = { NODE_ENV: "production" };
  assert.equal(devSignInEnabled(prodNoKeys), false);
  assert.equal(authorizeDevEmail("asha@iimb.ac.in", prodNoKeys), null);
  assert.equal(canSignIn({ provider: "dev", email: "asha@iimb.ac.in" }, prodNoKeys), false);

  const devWithOAuth = {
    NODE_ENV: "development",
    AUTH_PROVIDER: "google",
    AUTH_CLIENT_ID: "id",
    AUTH_CLIENT_SECRET: "secret",
  };
  assert.equal(oauthConfig(devWithOAuth)?.provider, "google");
  assert.equal(devSignInEnabled(devWithOAuth), false);
  assert.equal(authorizeDevEmail("asha@iimb.ac.in", devWithOAuth), null);
});

test("OAuth sign-in checks email verification for Google and rejects unallowed domains", () => {
  const prod = { NODE_ENV: "production" };
  assert.equal(canSignIn({ provider: "google", email: "a@iimb.ac.in", emailVerified: true }, prod), true);
  assert.equal(canSignIn({ provider: "google", email: "a@iimb.ac.in", emailVerified: false }, prod), false);
  assert.equal(canSignIn({ provider: "google", email: "a@gmail.com", emailVerified: true }, prod), false);
  assert.equal(canSignIn({ provider: "microsoft-entra-id", email: "a@iimb.ac.in" }, prod), true);
  assert.equal(canSignIn({ provider: "microsoft-entra-id", email: null }, prod), false);
});

test("route guard allows public paths and blocks signed-out access to all app routes", () => {
  for (const path of ["/", "/about", "/privacy", "/terms", "/sign-in", "/api/auth/signin"]) {
    assert.equal(isPublicPath(path), true);
    assert.equal(guardRequest({ pathname: path, email: null }), null);
  }
  for (const path of [
    "/home",
    "/practice",
    "/library",
    "/library/iima-2025-consulting-064",
    "/interviews",
    "/interviews/iima-2025-consulting-064",
    "/interviews/iima-2025-consulting-064/report/11111111-1111-4111-8111-111111111111",
    "/progress",
    "/settings",
    "/drill/denominator-a",
  ]) {
    assert.equal(isPublicPath(path), false);
    const redirectTo = guardRequest({ pathname: path, search: "?tab=1", email: null });
    assert.equal(redirectTo, `/sign-in?callbackUrl=${encodeURIComponent(path + "?tab=1")}`);
    assert.equal(guardRequest({ pathname: path, email: "outsider@gmail.com" }), `/sign-in?callbackUrl=${encodeURIComponent(path)}`);
    assert.equal(guardRequest({ pathname: path, email: "student@iimb.ac.in" }), null);
  }
  assert.equal(safeCallbackUrl("https://evil.example"), "/home");
  assert.equal(safeCallbackUrl("//evil.example"), "/home");
  assert.equal(safeCallbackUrl("/sign-in?error=AccessDenied"), "/home");
  assert.equal(safeCallbackUrl("/progress"), "/progress");
});

test("callbacks accept only bounded local paths and cannot loop through sign-in", () => {
  for (const value of [
    undefined, null, ["/settings"], 42, "settings", "/\\evil.example", "/\t/evil.example",
    "/a/..//evil.example", "/%2e%2e//evil.example", "/settings\r\n", "/sign-in#retry",
    "/a/../sign-in/?retry", "/" + "a".repeat(2048),
  ]) {
    assert.equal(safeCallbackUrl(value), "/home", JSON.stringify(value));
  }
  for (const path of ["/analytics?track=pm#progress", "/" + "a".repeat(2047)]) {
    assert.equal(safeCallbackUrl(path), path);
  }
});

test("a test sign-in session stops working once real sign-in is set up", () => {
  const google = { NODE_ENV: "development", AUTH_PROVIDER: "google", AUTH_CLIENT_ID: "id", AUTH_CLIENT_SECRET: "secret" } as const;
  assert.equal(sessionTrusted("dev", { NODE_ENV: "development" }), true);
  for (const env of [google, { NODE_ENV: "production" } as const]) {
    assert.equal(sessionTrusted("dev", env), false);
    assert.equal(sessionTrusted(undefined, env), false);
    assert.equal(sessionTrusted("google", env), true);
  }
});

test("guests get separate made-up accounts, only while the demo is on", () => {
  const demo = { NODE_ENV: "production", DEMO_MODE: "true" } as const;
  const off = { NODE_ENV: "production" } as const;
  const guest = newGuest(demo);
  assert.ok(guest);
  assert.notEqual(newGuest(demo)?.id, guest.id);
  assert.equal(mayUseSite(guest.email, demo), true);
  assert.equal(canSignIn({ provider: "guest", email: guest.email }, demo), true);
  assert.equal(sessionTrusted("guest", demo), true);

  assert.equal(guestSignInEnabled({ ...off, DEMO_MODE: "yes" }), false);
  assert.equal(newGuest(off), null);
  assert.equal(mayUseSite(guest.email, off), false);
  assert.equal(canSignIn({ provider: "guest", email: guest.email }, off), false);
  assert.equal(sessionTrusted("guest", off), false);
  assert.equal(canSignIn({ provider: "guest", email: "student@iimb.ac.in" }, demo), false);
  assert.equal(canSignIn({ provider: "google", email: guest.email, emailVerified: true }, demo), false);
});
