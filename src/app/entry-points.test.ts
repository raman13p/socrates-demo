import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

// Pages, server actions and the auth route are listed with their access rule below.
// next-auth cannot load under this test runner, so these checks read the source: a new entry point,
// or one that drops its sign-in check, fails here.

const appFiles = readdirSync("src/app", { recursive: true, encoding: "utf8" }).map(file => file.replaceAll("\\", "/"));
const read = (file: string) => readFileSync(file, "utf8");

// List each student-scoped call, including conditional and repeated reads.
const guardedPages: Record<string, { reads: string[]; component?: string }> = {
  "(app)/layout.tsx": { reads: ["readSettings"] },
  "(app)/dashboard/page.tsx": { reads: ["userActivity", "standing", "userRecommendations"] },
  "(app)/analytics/page.tsx": { reads: ["userProfile", "userActivity"] },
  "(app)/interviews/page.tsx": { reads: ["userRecommendations"] },
  "(app)/interviews/[caseId]/report/[sessionId]/page.tsx": { reads: ["reportOnce"] },
  "(app)/settings/page.tsx": { reads: ["readSettings"] },
  "(app)/finals/page.tsx": { reads: ["listEntries"] },
  "(app)/retest/[loopId]/page.tsx": { reads: ["readLoop", "retestSession", "reportOnce", "finishLoop", "chooseRetestCase"] },
  "(app)/consulting/page.tsx": { component: "TrackView", reads: ["userRecommendations", "drillStatus"] },
  "(app)/pm/page.tsx": { component: "TrackView", reads: ["userRecommendations", "drillStatus"] },
  "(app)/practice/page.tsx": { component: "Card", reads: ["drillStatus"] },
  "interviews/[caseId]/page.tsx": { reads: ["readSettings"] },
  "drill/[caseId]/page.tsx": { reads: ["readSettings", "readAttempt", "readAttempt"] },
};

// Pages that show no student data.
const openPages = [
  "layout.tsx",
  "(site)/layout.tsx",
  "(site)/page.tsx",
  "(site)/about/page.tsx",
  "(site)/privacy/page.tsx",
  "(site)/terms/page.tsx",
  "sign-in/page.tsx",
  "(app)/home/page.tsx",
  "(app)/progress/page.tsx",
  "(app)/learn/page.tsx",
  "(app)/learn/[track]/[slug]/page.tsx",
  "(app)/library/page.tsx",
  "(app)/library/[caseId]/page.tsx",
];

const studentData = /from "@\/(lib\/(storage|settings|attempts)|finals|profile|recommend|interview|whiteboard|components\/(TrackView|Card))|practice\/status"/;

const protectedActions: Record<string, string[]> = {
  "drill/actions.ts": ["submitAttempt", "retryEvaluation", "submitRewrite", "disputeResult", "transcribe", "speak"],
  "interviews/actions.ts": ["openInterview", "sendAnswer", "finishInterview"],
  "interviews/[caseId]/whiteboardActions.ts": ["loadWhiteboard", "saveWhiteboard"],
  "(app)/finals/actions.ts": ["saveEntry", "removeEntry"],
  "(app)/retest/actions.ts": ["startFix", "submitFix", "retryFeedback", "beginRetest", "openRetestInterview"],
  "(app)/settings/actions.ts": ["saveSettings", "signOutAction"],
  "sign-in/actions.ts": ["signInWithOAuth", "signInAsGuest", "signInWithDevEmail"],
};

function actionBodies(file: string) {
  const parts = read(`src/app/${file}`).split(/^export async function /m).slice(1);
  return new Map(parts.map(part => [part.slice(0, part.indexOf("(")), part.slice(part.indexOf("{\n") + 1)]));
}

function assertInOrder(source: string, steps: string[], label: string) {
  const positions = steps.map(step => source.indexOf(step));
  positions.forEach((position, i) => assert.ok(position >= 0, `${label}: missing ${steps[i]}`));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, `${label}: expected ${steps.join(" before ")}`);
}

test("every page and layout is either guarded or shows no student data", () => {
  const found = appFiles.filter(file => /(^|\/)(page|layout)\.tsx$/.test(file)).sort();
  assert.deepEqual(found, [...Object.keys(guardedPages), ...openPages].sort(), "add new pages to this test");
  const readers = new Set(Object.values(guardedPages).flatMap(page => page.reads));
  for (const [page, { reads, component }] of Object.entries(guardedPages)) {
    const source = read(`src/app/${page}`);
    if (component) {
      assert.ok(source.includes("<" + component + " "), page);
      assert.doesNotMatch(source.replace("@/components/" + component, ""), studentData, page);
    }
    const body = component ? read("src/components/" + component + ".tsx") : source;
    const guard = body.indexOf("const user = await requirePageUser(");
    assert.ok(guard >= 0, page);
    const calls = [...body.matchAll(/\b(\w+)\s*\(\s*(?=([^,)]*))/g)].filter(call => readers.has(call[1]));
    assert.deepEqual(calls.map(call => call[1]), reads, page);
    for (const call of calls) {
      assert.ok(call.index > guard, page);
      assert.equal(call[2].trim(), "user.id", page + " " + call[1]);
    }
  }
  for (const page of openPages) {
    assert.doesNotMatch(read(`src/app/${page}`), studentData, page);
  }
});

test("the sign-in page only reads whether the visitor is already signed in", () => {
  const source = read("src/app/sign-in/page.tsx");
  assert.match(source, /getCurrentUser\(\)/);
  assert.doesNotMatch(source, /\.id\b/);
});

test("every server action is listed, and each one that touches student data checks the user first", () => {
  const found = appFiles
    .filter(file => /\.tsx?$/.test(file) && /^["']use server["']/m.test(read(`src/app/${file}`)))
    .sort();
  assert.deepEqual(found, Object.keys(protectedActions).sort(), "add new action files to this test");
  for (const [file, names] of Object.entries(protectedActions)) {
    const bodies = actionBodies(file);
    assert.deepEqual([...bodies.keys()].sort(), [...names].sort(), file);
    for (const [name, body] of bodies) {
      if (file === "sign-in/actions.ts" || name === "signOutAction") continue;
      assert.match(body.trimStart(), /^(const user = )?await requireUser\(\);/, `${file} ${name}`);
    }
  }
});

test("sign-in actions check the email and callback before signing anyone in", () => {
  const bodies = actionBodies("sign-in/actions.ts");
  assertInOrder(bodies.get("signInWithOAuth") ?? "", ["safeCallbackUrl(", "signIn("], "signInWithOAuth");
  assertInOrder(
    bodies.get("signInWithDevEmail") ?? "",
    ["devSignInEnabled()", "safeCallbackUrl(", "isAllowedEmail(", 'signIn("dev"'],
    "signInWithDevEmail",
  );
  assertInOrder(bodies.get("signInAsGuest") ?? "", ["guestSignInEnabled()", 'signIn("guest"'], "signInAsGuest");
});

test("sign-out only ends the caller's own session", () => {
  const body = actionBodies("(app)/settings/actions.ts").get("signOutAction") ?? "";
  assert.deepEqual(body.match(/await [\w.]+/g), ["await import", "await signOut"]);
});

test("every route is listed, and the interviewer's voice checks the user before reading anything", () => {
  const routes = appFiles.filter(file => /(^|\/)route\.tsx?$/.test(file)).sort();
  assert.deepEqual(routes, ["api/auth/[...nextauth]/route.ts", "api/health/route.ts", "api/interviews/[sessionId]/voice/route.ts"], "add new routes to this test");
  const body = read("src/app/api/interviews/[sessionId]/voice/route.ts").split("export async function GET")[1];
  assertInOrder(body, ["getCurrentUser()", "status: 401", "interviewerLine(user.id", "forStudent(user.id"], "voice route");
});

test("the auth route only serves Auth.js, which refuses an email before moving any data", () => {
  assert.equal(read("src/app/api/auth/[...nextauth]/route.ts").trim(), 'import { handlers } from "@/auth";\n\nexport const { GET, POST } = handlers;');
  const auth = read("src/auth.ts");
  assertInOrder(auth, ["if (devSignInEnabled())", "Credentials("], "dev provider");
  assert.match(auth, /secret: authSecret\(\)/);
  assertInOrder(auth, ["if (!canSignIn(", "return false;", "migrateLegacyData("], "signIn callback");
});
