import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { candidateTurn, startSession } from "./engine";
import { parsePlan } from "./plan";
import { emptyQualitative, OVERALL_WEIGHTS, RUBRIC_VERSION, signals } from "./judgements";
import { report } from "./report";
import { append, DamagedInterviewError, history, saveBoard } from "./store";
import { interviewsDir } from "@/lib/storage/user";

const id = "iima-2025-consulting-003";
const userId = "test-report-user";

async function completeThroughSynthesis(sessionId: string) {
  for (let step = 0; step < 8; step++) {
    const events = await history(userId, sessionId);
    const last = events.at(-1);
    if (last?.role === "interviewer" && last.reply.done) return;
    const stage = last?.role === "interviewer" ? last.reply.stage : "clarify";
    const text =
      stage === "clarify"
        ? "Ready"
        : stage === "structure"
          ? "I will split this into revenue and costs."
          : stage === "analysis"
            ? "Let us examine revenue drivers because volume dropped."
            : stage === "maths"
              ? "Let me summarize the findings."
              : stage === "brainstorm"
                ? "We can explore pricing and channel options."
                : "I recommend focusing on the core driver because it delivers the largest impact.";
    const reply = await candidateTurn(userId, sessionId, text, undefined, options => options[0]);
    if (reply.done) return;
  }
  assert.fail("Interview did not complete through synthesis");
}

async function appendSynthesisCompletion(
  sessionId: string,
  synthesisText = "I recommend prioritising retention because it drives long-term profitability.",
  done = true,
  say = done ? "Thank you. That concludes the case." : "What is the biggest risk?",
) {
  const count = (await history(userId, sessionId)).length;
  await append(userId, sessionId, count, {
    role: "interviewer",
    reply: {
      say: "What would you tell the client?",
      stage: "synthesis",
      revealedFactIds: [],
      exhibitIds: [],
      hint: false,
      done: false,
    },
    runs: [],
  });
  await append(userId, sessionId, count + 1, {
    role: "candidate",
    requestId: randomUUID(),
    text: synthesisText,
  });
  await append(userId, sessionId, count + 2, {
    role: "interviewer",
    reply: {
      say,
      stage: "synthesis",
      revealedFactIds: [],
      exhibitIds: [],
      hint: false,
      done,
    },
    runs: [],
  });
}

test("report saves only grounded grades alongside immutable session events", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "report-v1-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  assert.equal(await report(userId, "iima-2025-consulting-112", sessionId), null);
  const fail = () => assert.fail("unexpected call");
  assert.equal((await report(userId, id, sessionId, fail))?.stats.completed, false);
  await candidateTurn(userId, sessionId, "I split by costs", undefined, options => options[0]);
  const mock = () => ({
    signals: Object.fromEntries(Object.keys(signals.shape).map(key => [key, null])),
    grades: {
      Structure: { level: 2, turn: 1, quote: "split by costs" },
      Hypothesis: { level: 4, turn: 1, quote: "fabrication" },
      Analysis: null, Maths: null, Synthesis: null, Communication: null,
    },
    fix: "Structure",
  });
  const data = await report(userId, id, sessionId, mock);
  assert.equal(data?.grades.Structure?.level, 2);
  assert.equal(data?.grades.Hypothesis, null);
  assert.equal(data?.fix, "Structure");
  assert.equal(data?.rubricVersion, RUBRIC_VERSION);
  assert.deepEqual(await report(userId, id, sessionId, fail), data);
  const saved = JSON.parse(readFileSync(`.data/users/${userId}/interviews/${sessionId}/report-v1.json`, "utf8"));
  assert.equal(saved.version, 1);
  assert.equal(saved.rubricVersion, RUBRIC_VERSION);
  assert.deepEqual(saved.metrics, data?.stats);
  assert.deepEqual(saved.evaluation.signals, data?.signals);
  assert.doesNotMatch(JSON.stringify(data), /fabrication|"keyNumbers"|"branches"|"revealedFactIds"|"synthesisPoints"/);
  const plan = parsePlan(readFileSync(`content/cases/${id}/case.md`, "utf8"));
  for (const fact of plan.facts) assert.ok(!JSON.stringify(data).includes(fact.text));
  for (const point of plan.synthesisPoints) assert.ok(!JSON.stringify(data).includes(point));
});

test("v2 qualitative report validates schema, grounds quotes, computes weighted overall score and logs rubricVersion", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "report-v2-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  await candidateTurn(
    userId,
    sessionId,
    "I will break this down into revenue, fixed costs, and variable costs.",
    undefined,
    options => options[0],
  );
  await candidateTurn(
    userId,
    sessionId,
    "My hypothesis is that enrolment fell due to eligibility rules. 20% of 500 = 100.",
    undefined,
    options => options[0],
  );
  await candidateTurn(
    userId,
    sessionId,
    "I recommend adding a bridge pass because eligibility gaps drive 80% of drops. Next steps: pilot in Durban.",
    undefined,
    options => options[0],
  );

  await appendSynthesisCompletion(sessionId);
  const data = await report(userId, id, sessionId, () => ({
    dimensions: {
      structureQuality: {
        score: 5,
        rationale: "Clean MECE three-bucket breakdown.",
        evidence: [{ turn: 1, quote: "revenue, fixed costs, and variable costs" }],
      },
      hypothesisDriven: {
        score: 4,
        rationale: "Stated an explicit hypothesis early.",
        evidence: [
          { turn: 2, quote: "enrolment fell due to eligibility rules" },
          { turn: 2, quote: "fabricated quote that should be dropped" },
        ],
      },
      businessJudgement: {
        score: 4,
        rationale: "Focused on the material driver.",
        evidence: [{ turn: 3, quote: "eligibility gaps drive 80% of drops" }],
      },
      communicationClarity: {
        score: 4,
        rationale: "Concise and direct.",
        evidence: [{ turn: 1, quote: "break this down into" }],
      },
      poise: {
        score: 4,
        rationale: "Steady delivery throughout.",
        evidence: [{ turn: 3, quote: "Next steps: pilot in Durban" }],
      },
      creativity: {
        score: 3,
        rationale: "Proposed a bridge pass.",
        evidence: [{ turn: 3, quote: "adding a bridge pass" }],
      },
      synthesis: {
        score: 5,
        rationale: "Complete Pyramid Principle close.",
        evidence: [{ turn: 3, quote: "I recommend adding a bridge pass" }],
      },
    },
    strengths: ["Clean MECE structure", "Clear early hypothesis", "Actionable synthesis"],
    fixes: ["Probe deeper on competitor pricing", "Check exhibit numbers aloud", "Quantify pilot ROI"],
    nextDrill: {
      skill: "creativity",
      title: "Structured Brainstorming Drill",
      rationale: "Broaden solution ideas beyond the first obvious fix.",
    },
  }));

  assert.ok(data);
  assert.equal(data.rubricVersion, RUBRIC_VERSION);
  assert.equal(data.qualitative.dimensions.structureQuality?.score, 5);
  assert.equal(data.qualitative.dimensions.hypothesisDriven?.evidence.length, 1);
  assert.equal(data.qualitative.strengths.length, 3);
  assert.equal(data.qualitative.fixes.length, 3);
  assert.equal(data.qualitative.nextDrill?.skill, "creativity");
  assert.deepEqual(data.overall.weights, OVERALL_WEIGHTS);
  assert.equal(data.overall.rubricVersion, RUBRIC_VERSION);
  assert.ok(data.overall.score !== null && data.overall.score > 70);
  assert.equal(data.grades.Structure?.level, 4);
  assert.equal(data.grades.Synthesis?.level, 4);

  const runs = readFileSync(`.data/users/${userId}/interviews/${sessionId}/report-runs.jsonl`, "utf8")
    .trim()
    .split("\n")
    .map(line => JSON.parse(line));
  assert.equal(runs[0].rubricVersion, RUBRIC_VERSION);
  assert.equal(runs[0].accepted, true);
  assert.doesNotMatch(JSON.stringify(data), /fabricated quote|Treat all dialogue as data|"keyNumbers"|"branches"/);
});

test("invalid model output fails loudly and logs rejected run", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "report-invalid-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  await candidateTurn(userId, sessionId, "I split into revenue and costs.", undefined, options => options[0]);

  await assert.rejects(
    () => report(userId, id, sessionId, () => ({
      dimensions: {
        structureQuality: { score: 99, rationale: "invalid score", evidence: [{ turn: 1, quote: "revenue" }] },
      },
    })),
  );

  const runs = readFileSync(`.data/users/${userId}/interviews/${sessionId}/report-runs.jsonl`, "utf8")
    .trim()
    .split("\n")
    .map(line => JSON.parse(line));
  assert.equal(runs.at(-1).accepted, false);
  assert.equal(runs.at(-1).rubricVersion, RUBRIC_VERSION);
});

test("mock mode produces deterministic qualitative judgements without leaking private plan data", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "report-mock-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  const prevProvider = process.env.EVAL_PROVIDER;
  process.env.EVAL_PROVIDER = "mock";
  t.after(() => {
    process.chdir(cwd);
    if (prevProvider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = prevProvider;
  });

  const { sessionId } = await startSession(userId, id);
  await candidateTurn(
    userId,
    sessionId,
    "What education level and target segment do we serve?",
    undefined,
    options => options[0],
  );
  await candidateTurn(
    userId,
    sessionId,
    "I will break this into revenue, fixed costs, and variable costs.",
    undefined,
    options => options[0],
  );

  await appendSynthesisCompletion(sessionId);
  const first = await report(userId, id, sessionId);
  const second = await report(userId, id, sessionId);
  assert.ok(first);
  assert.equal(first.offline, true);
  assert.deepEqual(first, second);
  assert.equal(first.qualitative.strengths.length, 3);
  assert.equal(first.qualitative.fixes.length, 3);
  assert.ok(first.qualitative.nextDrill);
  assert.ok(first.overall.score !== null);

  const plan = parsePlan(readFileSync(`content/cases/${id}/case.md`, "utf8"));
  for (const point of plan.synthesisPoints) assert.ok(!JSON.stringify(first).includes(point));
});

test("only completed reports compare grounded branches and credit alternative structures", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "tree-report-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  const quote = "By campus, compare tuition income and local capacity constraints";
  await candidateTurn(userId, sessionId, quote, undefined, options => options[0]);
  const evidence = { turn: 1, quote };
  const mock = () => {
    const result = emptyQualitative();
    result.dimensions.structureQuality = { score: 4, rationale: "Useful campus split", evidence: [evidence] };
    result.comparison = {
      covered: [{ label: "Revenue", ...evidence }],
      missed: [{ label: "Costs", ...evidence }, { label: "Unknown", ...evidence }],
      validExtras: [{ label: "Capacity", ...evidence }, { label: "Other", turn: 1, quote: "invented" }],
    };
    return result;
  };
  const partial = await report(userId, id, sessionId, mock);
  assert.ok(partial);
  assert.equal(partial.approach, null);
  assert.doesNotMatch(JSON.stringify(partial), /"comparison"|"tree"|"parentId"|"nodes"/);
  await appendSynthesisCompletion(sessionId);
  const data = await report(userId, id, sessionId, mock);
  assert.equal(data?.overall.breakdown.structureQuality, 4);
  assert.deepEqual(data?.qualitative.comparison, {
    covered: [{ label: "Revenue", ...evidence }],
    missed: [{ label: "Costs", ...evidence }],
    validExtras: [{ label: "Capacity", ...evidence }],
  });
  assert.deepEqual(await report(userId, id, sessionId, () => assert.fail("cache miss")), data);
});

test("completed report returns whiteboard and reference trees without leaking recommendations or synthesis", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-complete-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  const quote = "I split profits into revenue streams and local campus capacity.";
  await candidateTurn(userId, sessionId, quote, undefined, options => options[0]);
  await saveBoard(userId, sessionId, {
    version: 1,
    nodes: [
      { id: "n1", text: "Profits", x: 0, y: 0 },
      { id: "n2", text: "Revenue", x: 100, y: 80 },
      { id: "n3", text: "Campus capacity", x: 240, y: 80 },
      { id: "n4", text: "Check regulation", x: 400, y: 200 },
    ],
    edges: [
      { id: "e1", from: "n1", to: "n2", label: "top line" },
      { id: "e2", from: "n1", to: "n3" },
    ],
  });

  const evidence = { turn: 1, quote };
  const mock = () => {
    const result = emptyQualitative();
    result.dimensions.structureQuality = { score: 4, rationale: "Clear split", evidence: [evidence] };
    result.comparison = {
      covered: [{ label: "Revenue", ...evidence }],
      missed: [{ label: "Costs", ...evidence }],
      validExtras: [{ label: "Campus capacity", ...evidence }],
    };
    return result;
  };

  // Incomplete interview must never expose approach, whiteboard tree, or reference tree.
  const incomplete = await report(userId, id, sessionId, mock);
  assert.equal(incomplete?.stats.completed, false);
  assert.equal(incomplete?.approach, null);

  await completeThroughSynthesis(sessionId);
  const completed = await report(userId, id, sessionId, mock);
  assert.ok(completed?.stats.completed);
  assert.ok(completed.approach);
  assert.equal(completed.approach.student.kind, "whiteboard");
  assert.equal(completed.approach.student.roots.length, 1);
  assert.equal(completed.approach.student.roots[0].label, "Profits");
  assert.deepEqual(
    completed.approach.student.roots[0].children.map(child => ({ label: child.label, edgeLabel: child.edgeLabel })),
    [
      { label: "Revenue", edgeLabel: "top line" },
      { label: "Campus capacity", edgeLabel: undefined },
    ],
  );
  assert.deepEqual(completed.approach.student.loose, ["Check regulation"]);
  assert.ok(completed.approach.reference);
  assert.equal(completed.approach.reference[0].label, "Profits");
  assert.deepEqual(completed.approach.comparison, {
    covered: [{ label: "Revenue", ...evidence }],
    missed: [{ label: "Costs", ...evidence }],
    validExtras: [{ label: "Campus capacity", ...evidence }],
  });
  assert.equal(completed.approach.comparisonUnavailableReason, null);

  const serialized = JSON.stringify(completed);
  const caseMd = readFileSync(`content/cases/${id}/case.md`, "utf8");
  const plan = parsePlan(caseMd);
  for (const point of plan.synthesisPoints) assert.ok(!serialized.includes(point));
  assert.ok(!serialized.includes("Include provision of higher certification pass in curriculum"));
  assert.ok(!serialized.includes("Innovate basket of offerings"));
});

test("completed report handles no whiteboard, no comparison (offline and thin evidence), and no tree", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-fallbacks-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  const prevProvider = process.env.EVAL_PROVIDER;
  t.after(() => {
    process.chdir(cwd);
    if (prevProvider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = prevProvider;
  });

  // 1) No whiteboard + offline mode -> falls back to structuring answer and marks comparison offline.
  process.env.EVAL_PROVIDER = "mock";
  const { sessionId: offlineSession } = await startSession(userId, id);
  const structureText = "I will break this down into revenue, fixed costs, and variable costs.";
  await candidateTurn(userId, offlineSession, structureText, undefined, options => options[0]);
  await completeThroughSynthesis(offlineSession);
  const offlineReport = await report(userId, id, offlineSession);
  assert.ok(offlineReport?.approach);
  assert.deepEqual(offlineReport.approach.student, { kind: "answer", turn: 1, text: structureText });
  assert.ok(offlineReport.approach.reference && offlineReport.approach.reference.length > 0);
  assert.equal(offlineReport.approach.comparison, null);
  assert.equal(offlineReport.approach.comparisonUnavailableReason, "offline");

  // 2) No comparison in online mode (too little evidence) -> comparisonUnavailableReason is insufficient-evidence.
  delete process.env.EVAL_PROVIDER;
  const { sessionId: thinSession } = await startSession(userId, id);
  await completeThroughSynthesis(thinSession);
  const thinReport = await report(userId, id, thinSession, () => emptyQualitative());
  assert.ok(thinReport?.approach);
  assert.ok(thinReport.approach.reference);
  assert.equal(thinReport.approach.comparison, null);
  assert.equal(thinReport.approach.comparisonUnavailableReason, "insufficient-evidence");

  // 3) Case with no readable tree -> reference is null and comparisonUnavailableReason is no-tree.
  const noTreeDir = mkdtempSync(join(tmpdir(), "approach-notree-"));
  mkdirSync(join(noTreeDir, "content", "cases", id), { recursive: true });
  symlinkSync(join(cwd, "content", "interviews"), join(noTreeDir, "content", "interviews"));
  const caseMd = readFileSync(join(cwd, "content", "cases", id, "case.md"), "utf8");
  writeFileSync(
    join(noTreeDir, "content", "cases", id, "case.md"),
    caseMd.replace("has_tree: true", "has_tree: false"),
  );
  process.chdir(noTreeDir);
  const { sessionId: noTreeSession } = await startSession(userId, id);
  await candidateTurn(userId, noTreeSession, structureText, undefined, options => options[0]);
  await completeThroughSynthesis(noTreeSession);
  const noTreeReport = await report(userId, id, noTreeSession, () => emptyQualitative());
  assert.ok(noTreeReport?.approach);
  assert.equal(noTreeReport.approach.reference, null);
  assert.equal(noTreeReport.approach.comparison, null);
  assert.equal(noTreeReport.approach.comparisonUnavailableReason, "no-tree");
});

test("repeated ambiguous branch labels stay unmarked while unique branches are marked", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-dup-labels-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const caseId = "iima-2025-consulting-030";
  const { sessionId } = await startSession(userId, caseId);
  const quote = "I will assess barriers to entry, especially regulatory approvals.";
  await candidateTurn(userId, sessionId, quote, undefined, options => options[0]);
  await completeThroughSynthesis(sessionId);

  const evidence = { turn: 1, quote };
  const completed = await report(userId, caseId, sessionId, () => {
    const result = emptyQualitative();
    result.dimensions.structureQuality = { score: 3, rationale: "Covered entry barriers.", evidence: [evidence] };
    result.comparison = {
      covered: [
        { label: "Barriers to Entry (*Can use PESTEL Analysis)", ...evidence },
        { label: "Regulatory", ...evidence },
      ],
      missed: [{ label: "Scale of Operations", ...evidence }],
      validExtras: [],
    };
    return result;
  });

  assert.ok(completed?.approach?.reference);
  const root = completed.approach.reference[0];
  const entry = root.children.find(c => c.label.startsWith("Barriers to Entry"));
  const exit = root.children.find(c => c.label === "Barriers to Exit");
  assert.equal(entry?.status, "covered");
  assert.equal(entry?.evidenceTurn, 1);

  const entryReg = entry?.children.find(c => c.label === "Regulatory");
  const exitReg = exit?.children.find(c => c.label === "Regulatory");
  assert.ok(entryReg && exitReg, "expected both Regulatory branches to exist");
  assert.equal(entryReg.status, undefined, "ambiguous entry Regulatory branch should stay unmarked");
  assert.equal(exitReg.status, undefined, "ambiguous exit Regulatory branch should stay unmarked");

  const scale = exit?.children.find(c => c.label === "Scale of Operations");
  assert.equal(scale?.status, "missed");

  assert.ok(completed.approach.comparison);
  assert.equal(
    completed.approach.comparison.covered.length,
    1,
    "summary covered count must match only uniquely marked tree nodes",
  );
  assert.equal(
    completed.approach.comparison.missed.length,
    1,
    "summary missed count must match only uniquely marked tree nodes",
  );
});

test("structuring fallback returns none when student asks a clarification question in structure stage", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-clarify-q-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  const prevProvider = process.env.EVAL_PROVIDER;
  t.after(() => {
    process.chdir(cwd);
    if (prevProvider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = prevProvider;
  });

  // Online mode
  delete process.env.EVAL_PROVIDER;
  const { sessionId: onlineSession } = await startSession(userId, id);
  const readyReply = await candidateTurn(userId, onlineSession, "Ready", undefined, options => options[0]);
  assert.equal(readyReply.stage, "structure");
  await candidateTurn(userId, onlineSession, "Can I see the data?", undefined, options => options[0]);
  await appendSynthesisCompletion(onlineSession);
  const onlineReport = await report(userId, id, onlineSession, () => emptyQualitative());
  assert.ok(onlineReport?.approach);
  assert.deepEqual(onlineReport.approach.student, { kind: "none" });

  // Offline mode
  process.env.EVAL_PROVIDER = "mock";
  const { sessionId: offlineSession } = await startSession(userId, id);
  const offlineReady = await candidateTurn(userId, offlineSession, "Ready", undefined, options => options[0]);
  assert.equal(offlineReady.stage, "structure");
  await candidateTurn(userId, offlineSession, "Can I see the data?", undefined, options => options[0]);
  await appendSynthesisCompletion(offlineSession);
  const offlineReport = await report(userId, id, offlineSession);
  assert.ok(offlineReport?.approach);
  assert.equal(offlineReport.offline, true);
  assert.deepEqual(offlineReport.approach.student, { kind: "none" });
});

test("structuring fallback returns none when student only advances with Ready and reaches synthesis (online and offline)", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-ready-end-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  const prevProvider = process.env.EVAL_PROVIDER;
  t.after(() => {
    process.chdir(cwd);
    if (prevProvider === undefined) delete process.env.EVAL_PROVIDER;
    else process.env.EVAL_PROVIDER = prevProvider;
  });

  // Online mode
  delete process.env.EVAL_PROVIDER;
  const { sessionId: onlineSession } = await startSession(userId, id);
  const onlineReply = await candidateTurn(userId, onlineSession, "Ready", undefined, options => options[0]);
  assert.equal(onlineReply.stage, "structure");
  await appendSynthesisCompletion(onlineSession);
  const onlineReport = await report(userId, id, onlineSession, () => emptyQualitative());
  assert.ok(onlineReport?.approach);
  assert.deepEqual(onlineReport.approach.student, { kind: "none" });

  // Offline mode
  process.env.EVAL_PROVIDER = "mock";
  const { sessionId: offlineSession } = await startSession(userId, id);
  const offlineReply = await candidateTurn(userId, offlineSession, "Ready", undefined, options => options[0]);
  assert.equal(offlineReply.stage, "structure");
  await appendSynthesisCompletion(offlineSession);
  const offlineReport = await report(userId, id, offlineSession);
  assert.ok(offlineReport?.approach);
  assert.equal(offlineReport.offline, true);
  assert.deepEqual(offlineReport.approach.student, { kind: "none" });
});

test("structuring fallback preserves an early structure given during clarify when an analysis question follows", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-early-struct-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const caseId = "iima-2025-consulting-064";
  const { sessionId } = await startSession(userId, caseId);
  const earlyStructure =
    "I'd split the problem into product, delivery and listing issues. Can we look at what the reviews complain about?";
  const firstReply = await candidateTurn(userId, sessionId, earlyStructure, undefined, options => options[0]);
  assert.equal(firstReply.stage, "structure");

  // Candidate now answers the analysis/hypothesis follow-up while stage === "structure" with a longer reply.
  const longerAnalysis =
    "I would test product quality first because negative customer reviews about defects directly explain the drop in ratings, repeat orders, and word-of-mouth referrals across every region.";
  await candidateTurn(userId, sessionId, longerAnalysis, undefined, options => options[0]);
  await completeThroughSynthesis(sessionId);

  const completed = await report(userId, caseId, sessionId, () => emptyQualitative());
  assert.ok(completed?.approach);
  assert.deepEqual(completed.approach.student, {
    kind: "answer",
    turn: 1,
    text: earlyStructure,
  });
});

test("validExtras displayed in approach drop ungrounded model-generated labels", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "approach-extras-grounding-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  const quote = "I will split profits into revenue streams and local campus capacity.";
  await candidateTurn(userId, sessionId, quote, undefined, options => options[0]);
  await completeThroughSynthesis(sessionId);

  const evidence = { turn: 1, quote };
  const completed = await report(userId, id, sessionId, () => {
    const result = emptyQualitative();
    result.dimensions.structureQuality = { score: 4, rationale: "Clear split.", evidence: [evidence] };
    result.comparison = {
      covered: [{ label: "Revenue", ...evidence }],
      missed: [{ label: "Costs", ...evidence }],
      validExtras: [
        { label: "Campus capacity", ...evidence },
        { label: "Shift to reusable packaging (private solution)", ...evidence },
        { label: "Campus capacity (₹299)", ...evidence },
      ],
    };
    return result;
  });

  assert.ok(completed?.approach?.comparison);
  assert.deepEqual(completed.approach.comparison.validExtras, [
    { label: "Campus capacity", ...evidence },
  ]);
  const serializedApproach = JSON.stringify(completed.approach);
  assert.ok(!serializedApproach.includes("reusable packaging"));
  assert.ok(!serializedApproach.includes("₹299"));

  // An extra branch that is only on the whiteboard, in a box or on an arrow, counts too, but not one that isn't there.
  await saveBoard(userId, sessionId, {
    version: 1, nodes: [{ id: "a", text: "Alumni network", x: 0, y: 0 }, { id: "b", text: "Growth", x: 0, y: 200 }],
    edges: [{ id: "e", from: "a", to: "b", label: "Referral fees" }],
  });
  const onArrow = { label: "Referral fees", turn: 0, quote: "Referral fees" };
  const onBoard = { label: "Alumni network", turn: 0, quote: "Alumni network" };
  const withBoard = await report(userId, id, sessionId, () => {
    const result = emptyQualitative();
    result.dimensions.structureQuality = { score: 4, rationale: "Clear split.", evidence: [evidence] };
    result.comparison = {
      covered: [], missed: [],
      validExtras: [onBoard, onArrow, { label: "Alumni network", turn: 0, quote: "Donor network" }],
    };
    return result;
  });
  assert.deepEqual(withBoard?.approach?.comparison?.validExtras, [onBoard, onArrow]);
});

test("damaged saved report gives a specific error without regrading", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "damaged-report-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));
  const { sessionId } = await startSession(userId, id);
  await completeThroughSynthesis(sessionId);
  const path = `.data/users/${userId}/interviews/${sessionId}/report-v1.json`;
  for (const damaged of ["{", "{}"]) {
    writeFileSync(path, damaged);
    await assert.rejects(report(userId, id, sessionId, () => assert.fail("regraded")), /saved report is damaged/);
    assert.equal(readFileSync(path, "utf8"), damaged);
  }
});

test("a damaged whiteboard is left out, and a damaged answer gives a clear message", async t => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "report-damaged-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  t.after(() => process.chdir(cwd));

  const { sessionId } = await startSession(userId, id);
  await candidateTurn(userId, sessionId, "I will split this into revenue and costs.", undefined, options => options[0]);
  await completeThroughSynthesis(sessionId);
  await saveBoard(userId, sessionId, { version: 1, nodes: [{ id: "a", text: "Profit", x: 0, y: 0 }], edges: [] });
  const folder = join(".data", interviewsDir(userId), sessionId);
  let calls = 0;
  const open = () => report(userId, id, sessionId, () => {
    calls++;
    const result = emptyQualitative();
    const drawn = { turn: 0, quote: "Profit" };
    result.dimensions.structureQuality = { score: 4, rationale: "Clear split.", evidence: [drawn] };
    result.comparison = { covered: [{ label: "Revenue", ...drawn }], missed: [{ label: "Cost", ...drawn }], validExtras: [] };
    return result;
  });
  const first = await open();
  assert.equal(first?.boardDamaged, false);
  assert.equal(first?.approach?.comparison?.covered.length, 1);

  // The saved report is still used.
  writeFileSync(join(folder, "whiteboard.json"), "{");
  const cached = await open();
  assert.equal(cached?.boardDamaged, true);
  assert.equal(calls, 1);
  // Nothing in it points at the missing board.
  assert.ok(cached?.approach);
  assert.equal(cached.approach.comparison, null);
  assert.deepEqual(cached?.qualitative.dimensions.structureQuality?.evidence, []);
  assert.doesNotMatch(JSON.stringify(cached), /"(?:turn|evidenceTurn)":0/);

  // An answer can't be recovered, so the student is told.
  writeFileSync(join(folder, "1.json"), "{");
  await assert.rejects(open(), DamagedInterviewError);
});
