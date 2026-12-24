import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { after, before, beforeEach, describe, test } from "node:test";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { addEntry, listEntries } from "@/finals/store";
import { candidateTurn, endInterview, startSession } from "@/interview/engine";
import { emptyQualitative } from "@/interview/judgements";
import { report } from "@/interview/report";
import { reportOnce } from "@/interview/report-once";
import { append, claimBlocked, DamagedInterviewError, history, readBoard, saveBoard } from "@/interview/store";
import { markLearnRead, readJourneyProgress, recordCheckpoint } from "@/journey/store";
import { grade, listAttempts, readAttempt, saveAttempt } from "@/lib/attempts/store";
import { forStudent, reserve, SpendLimitError } from "@/lib/llm/budget";
import { defaultSettings, readSettings, writeSettings } from "@/lib/settings/store";
import { userActivity, userProfile } from "@/profile/store";
import { gradeExercise, openRetest, readLoop, retestSession, startLoop, startRetest, submitExercise } from "@/retest/store";
import { ClaimLostError, withClaim } from "./claim";
import { storage } from ".";
import { copyFiles } from "./copy";
import { fileStorage } from "./files";
import { databaseStorage } from "./postgres";
import type { Storage } from "./types";

type Database = Parameters<typeof databaseStorage>[0];

const caseId = "iima-2025-consulting-003";
const other = "iima-2025-consulting-064";
const migration = readFileSync("db/001_documents.sql", "utf8");
const shared = globalThis as typeof globalThis & { socratesStorage?: Storage };

function inMemory(pg: PGlite | Transaction): Database {
  return {
    query: async <Row>(text: string, values: unknown[]) => (await pg.query<Row>(text, values)).rows,
    transaction: run => (pg as PGlite).transaction(tx => run(inMemory(tx))),
  };
}

const cwd = process.cwd();
let dir: string;
let pg: PGlite;

before(async () => {
  pg = new PGlite();
  await pg.exec(migration);
  await pg.exec(migration);
});

beforeEach(async () => {
  process.chdir(cwd);
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = mkdtempSync(join(tmpdir(), "socrates-storage-"));
  symlinkSync(join(cwd, "content"), join(dir, "content"));
  process.chdir(dir);
  await pg.exec("truncate documents, log_lines");
});

after(async () => {
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
  delete shared.socratesStorage;
  await pg.close();
});

for (const kind of ["files", "database"] as const) {
  describe(`${kind} storage`, () => {
    let store: Storage;
    beforeEach(() => {
      store = kind === "files" ? fileStorage : databaseStorage(inMemory(pg));
      shared.socratesStorage = store;
    });

    test("saves, replaces and reads text, including Hindi and quotes", async () => {
      assert.equal(await store.read("users/a/settings.json"), null);
      await store.write("users/a/settings.json", "one");
      await store.write("users/a/settings.json", "₹5 करोड़ 'quoted' \"twice\" \\ $1");
      assert.equal(await store.read("users/a/settings.json"), "₹5 करोड़ 'quoted' \"twice\" \\ $1");
    });

    test("finds documents inside one folder only", async () => {
      for (const path of ["users/a/x/1.json", "users/a/x/0.json", "users/ab/x/0.json", "users/a.json", "users/a/x/1.blocked"]) {
        await store.write(path, path);
      }
      await store.log("users/a/x/runs.jsonl", "a log is not a document");
      assert.deepEqual((await store.find("users/a")).map(({ path }) => path),
        ["users/a/x/0.json", "users/a/x/1.blocked", "users/a/x/1.json"]);
      assert.deepEqual((await store.find("users", ["0.json"])).map(({ body }) => body),
        ["users/a/x/0.json", "users/ab/x/0.json"]);
      assert.deepEqual(await store.find("users/none"), []);
    });

    test("of many callers at once, one creates and one takes", async () => {
      const made = await Promise.all(Array.from({ length: 8 }, (_, i) => store.create("users/a/0.json", String(i))));
      assert.equal(made.filter(Boolean).length, 1);
      assert.equal(await store.read("users/a/0.json"), String(made.indexOf(true)));
      const taken = await Promise.all(Array.from({ length: 8 }, () => store.take("users/a/0.json")));
      assert.equal(taken.filter(body => body !== null).length, 1);
      assert.equal(await store.read("users/a/0.json"), null);
    });

    test("exclusive work never loses a change, and an error releases the lock", async () => {
      await store.write("count.json", "0");
      await Promise.all(Array.from({ length: 20 }, () => store.exclusive("count.json", async inside =>
        inside.write("count.json", String(Number(await inside.read("count.json")) + 1)))));
      assert.equal(await store.read("count.json"), "20");
      await assert.rejects(store.exclusive("count.json", async () => { throw new Error("stop"); }), /stop/);
      assert.equal(await store.exclusive("count.json", inside => inside.read("count.json")), "20");
    });

    test("a full interview is saved, and stays the student's own", async () => {
      const { sessionId } = await startSession("alice", caseId);
      const request = randomUUID();
      const mock = {
        interviewer: () => ({ say: "What would you explore first?", stage: "clarify", revealedFactIds: [], exhibitIds: [], hint: false, done: false }),
        guard: () => ({ leaks: false, reason: "" }),
      };
      const answers = await Promise.allSettled([
        candidateTurn("alice", sessionId, "I would split profit into revenue and cost.", request, mock),
        candidateTurn("alice", sessionId, "I would split profit into revenue and cost.", request, mock),
      ]);
      assert.ok(answers.some(({ status }) => status === "fulfilled"));
      assert.equal((await history("alice", sessionId)).filter(event => event.role === "candidate").length, 1);

      const board = { version: 1, nodes: [{ id: "n1", text: "Profit", x: 1, y: 2 }], edges: [] };
      await saveBoard("alice", sessionId, board);
      assert.deepEqual(await readBoard("alice", sessionId), board);

      await Promise.all([endInterview("alice", sessionId), endInterview("alice", sessionId)]);
      const events = await history("alice", sessionId);
      assert.equal(events.length, 5);
      assert.equal((await userActivity("alice")).history.length, 1);
      assert.equal((await userProfile("alice")).count, 1);

      await assert.rejects(history("bob", sessionId), /Invalid session/);
      await assert.rejects(saveBoard("bob", sessionId, board), /Invalid session/);
      assert.equal((await userProfile("bob")).count, 0);
    });

    test("settings, finals, learning and drill answers survive changes made at once", async () => {
      assert.deepEqual(await readSettings("alice"), defaultSettings);
      await writeSettings("alice", { ...defaultSettings, theme: "dark" });
      assert.equal((await readSettings("alice")).theme, "dark");
      assert.deepEqual(await readSettings("bob"), defaultSettings);

      const entry = { company: "Firm", role: "Associate", track: "consulting", stage: "applied" } as const;
      await Promise.all(["A", "B", "C"].map(company => addEntry("alice", { ...entry, company })));
      assert.deepEqual((await listEntries("alice")).map(({ company }) => company).sort(), ["A", "B", "C"]);
      assert.deepEqual(await listEntries("bob"), []);

      await Promise.all([
        markLearnRead("alice", "issue-trees"),
        recordCheckpoint("alice", "fixture-consulting", "m1-basics", ["MECE"]),
      ]);
      const progress = await readJourneyProgress("alice");
      assert.equal(Object.keys(progress.learnRead).length, 1);
      assert.equal(Object.keys(progress.checkpoints).length, 1);

      const id = randomUUID();
      await Promise.all([saveAttempt("alice", id, "Same answer"), saveAttempt("alice", id, "Same answer")]);
      await assert.rejects(saveAttempt("alice", id, "Another answer"), /already used/);
      assert.equal((await listAttempts("alice")).length, 1);
      assert.equal(await readAttempt("bob", id), null);
    });

    test("an answer is saved before the model runs, and an interrupted one is answered once", async t => {
      const { sessionId } = await startSession("alice", caseId);
      const text = "I would split profit into revenue and cost.";
      const seen: unknown[] = [];
      await candidateTurn("alice", sessionId, text, randomUUID(), {
        interviewer: async () => {
          const last = (await history("alice", sessionId)).at(-1);
          seen.push(last?.role === "candidate" && last.text);
          return { say: "What would you explore first?", stage: "clarify", revealedFactIds: [], exhibitIds: [], hint: false, done: false };
        },
        guard: () => ({ leaks: false, reason: "" }),
      });
      assert.deepEqual(seen, [text]);
      const request = randomUUID();
      await append("alice", sessionId, 3, { role: "candidate", requestId: request, text: "Costs first." });
      t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 91_000 });
      let calls = 0;
      const resend = () => candidateTurn("alice", sessionId, "Costs first.", request, options => {
        calls++;
        return options[0];
      });
      const [first, second] = await Promise.all([resend(), resend()]);
      assert.deepEqual(first, second);
      assert.equal(calls, 1);
      assert.equal((await history("alice", sessionId)).length, 5);
    });

    test("a report, a drill and a retest exercise opened twice are each graded once", async () => {
      const { sessionId } = await startSession("alice", caseId);
      await candidateTurn("alice", sessionId, "I would split profit into revenue and cost.", undefined, options => options[0]);
      let calls = 0;
      const open = () => reportOnce("alice", caseId, sessionId, () => {
        calls++;
        return emptyQualitative();
      });
      const [first, second] = await Promise.all([open(), open()]);
      assert.ok(first);
      assert.deepEqual(first.grades, second?.grades);
      assert.equal(calls, 1);

      const run = { modelId: "mock", promptVersion: "1", rubricVersion: "1", usage: { inputTokens: 0, outputTokens: 0 }, costUsd: 0, latencyMs: 1 };
      const feedback = { verdict: "sound" as const, why_it_matters: "Reason", one_action: "Action" };
      const evaluate = async () => {
        calls++;
        return { feedback, run };
      };
      calls = 0;
      const drill = randomUUID();
      await saveAttempt("alice", drill, "Check costs.");
      await Promise.all([grade("alice", drill, evaluate), grade("alice", drill, evaluate)]);
      assert.equal(calls, 1);
      assert.equal((await readAttempt("alice", drill))?.runs.length, 1);

      calls = 0;
      const input = { caseId, sessionId, skill: "Structure" as const, before: { level: 1, turn: 1, quote: "split profit" } };
      const [loop, same] = await Promise.all([startLoop("alice", input), startLoop("alice", input)]);
      assert.equal(loop.id, same.id);
      await submitExercise("alice", loop.id, randomUUID(), "Fixed and variable costs.");
      await Promise.all([1, 2].map(() => gradeExercise("alice", loop.id, evaluate, "submit")));
      assert.equal(calls, 1);
      assert.equal((await readLoop("alice", loop.id))?.exercise?.runs.length, 1);
    });

    test("a server that froze while grading can't add its late result", async () => {
      const run = { modelId: "test", promptVersion: "1", rubricVersion: "1", latencyMs: 1, usage: { inputTokens: 0, outputTokens: 0 }, costUsd: 0 };
      // While this server was frozen, another one took over, saved its own result and finished.
      const overtaken = (path: string, addRun: (saved: string) => unknown) => async () => {
        await store.write(`${path}.grading`, JSON.stringify({ token: randomUUID(), at: Date.now() }));
        await store.write(path, JSON.stringify(addRun(await store.read(path) ?? "")));
        await store.take(`${path}.grading`);
        return { feedback: null, run: { ...run, modelId: "late" } };
      };
      const drill = randomUUID();
      await saveAttempt("alice", drill, "Check costs.");
      await grade("alice", drill, overtaken(`users/alice/attempts/${drill}.json`, saved => ({ ...JSON.parse(saved), runs: [run] })));
      assert.deepEqual((await readAttempt("alice", drill))?.runs.map(({ modelId }) => modelId), ["test"]);

      const { id } = await startLoop("alice", {
        caseId, sessionId: randomUUID(), skill: "Structure", before: { level: 1, turn: 1, quote: "split profit" },
      });
      await submitExercise("alice", id, randomUUID(), "Fixed and variable costs.");
      await gradeExercise("alice", id, overtaken(`users/alice/retests/${id}.json`, saved => {
        const loop = JSON.parse(saved);
        return { ...loop, exercise: { ...loop.exercise, runs: [run] } };
      }), "submit");
      assert.deepEqual((await readLoop("alice", id))?.exercise?.runs.map(({ modelId }) => modelId), ["test"]);
    });

    test("a damaged blocked turn stays, so the reply and runs it holds aren't lost", async () => {
      const sessionId = randomUUID();
      const path = `users/alice/interviews/${sessionId}/3.blocked`;
      await store.write(path, '{"runs": "damaged"}');
      await assert.rejects(claimBlocked("alice", sessionId, 3));
      assert.equal(await store.read(path), '{"runs": "damaged"}');
      await store.write(path, JSON.stringify({ runs: [], attempt: 1 }));
      const claims = await Promise.all([1, 2].map(() => claimBlocked("alice", sessionId, 3)));
      assert.deepEqual(claims.filter(Boolean), [{ runs: [], attempt: 1 }]);
    });

    test("a retest whose first save failed continues with the interview it started", async () => {
      const { id } = await startLoop("alice", {
        caseId, sessionId: randomUUID(), skill: "Structure", before: { level: 1, turn: 1, quote: "split profit" },
      });
      await submitExercise("alice", id, randomUUID(), "Fixed and variable costs.");
      await startRetest("alice", id, async () => other);
      const started: string[] = [];
      const open = (after = () => {}) => openRetest("alice", id, () => assert.fail("no other case is needed"), async (caseId, sessionId) => {
        await startSession("alice", caseId, sessionId);
        started.push(sessionId);
        after();
      });
      await assert.rejects(open(() => { throw new Error("connection lost"); }), /connection lost/);
      assert.deepEqual(await open(), { caseId: other, sessionId: started[0] });
      assert.equal(started.length, 1);
    });

    test("a server that lost its claim can't replace newer work", async () => {
      await store.write("work.json", "old");
      await withClaim("work.claim", async commit => {
        await commit(inside => inside.write("work.json", "mine"));
        // This server froze, and another one took over and finished.
        await store.write("work.claim", JSON.stringify({ token: randomUUID(), at: Date.now() }));
        await store.write("work.json", "newer");
        await assert.rejects(commit(inside => inside.write("work.json", "stale")), ClaimLostError);
      });
      assert.equal(await store.read("work.json"), "newer");
      assert.notEqual(await store.read("work.claim"), null);
    });

    test("answers sent at once cannot pass the spending limit together", async () => {
      const results = await Promise.allSettled(Array.from({ length: 6 }, () => forStudent("alice", () => reserve(0.3))));
      assert.equal(results.filter(({ status }) => status === "fulfilled").length, 3);
      for (const result of results) if (result.status === "rejected") assert.ok(result.reason instanceof SpendLimitError);
    });
  });
}

test("separate processes never lose a change, even after one stopped while holding the lock", async () => {
  const run = promisify(execFile);
  const { stdout: stopped } = await run(process.execPath, ["-p", "process.pid"]);
  await fileStorage.write("count.json", "0");
  writeFileSync(".data/count.json.lock", `${stopped.trim()} ${Date.now()} ${randomUUID()}`);
  const script = `
    import { fileStorage } from ${JSON.stringify(join(cwd, "src/lib/storage/files.ts"))};
    for (let i = 0; i < 25; i++) await fileStorage.exclusive("count.json", async inside =>
      inside.write("count.json", String(Number(await inside.read("count.json")) + 1)));
    for (let i = 0; i < 25; i++) await fileStorage.log("runs.jsonl", "added");
    console.log(await fileStorage.create("first.json", String(process.pid)));`;
  writeFileSync("worker.mts", script);
  // Full, so the first line added moves it aside.
  writeFileSync(".data/runs.jsonl", "x".repeat(5 * 1024 * 1024));
  const made = await Promise.all(Array.from({ length: 4 }, () =>
    run(process.execPath, ["--conditions=react-server", "--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href, "worker.mts"])));
  assert.equal(await fileStorage.read("count.json"), "100");
  assert.equal(made.filter(({ stdout }) => stdout.trim() === "true").length, 1);
  assert.deepEqual(readdirSync(".data").sort(), ["count.json", "first.json", "runs.jsonl", "runs.jsonl.1"]);
  assert.equal(statSync(".data/runs.jsonl.1").size, 5 * 1024 * 1024);
  assert.equal(readFileSync(".data/runs.jsonl", "utf8"), "added\n".repeat(100));
});

test("locks and claims left by an older version don't block anyone", async () => {
  await fileStorage.write("count.json", "7");
  writeFileSync(".data/count.json.lock", "");
  assert.equal(await fileStorage.exclusive("count.json", inside => inside.read("count.json")), "7");
  shared.socratesStorage = fileStorage;
  writeFileSync(".data/work.claim", randomUUID());
  assert.equal(await withClaim("work.claim", async () => "done"), "done");
});

test("tests keep using files when the terminal has a database address", () => {
  delete shared.socratesStorage;
  const before = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://nobody@localhost:1/none";
  try {
    assert.equal(storage(), fileStorage);
  } finally {
    if (before === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before;
  }
});

test("the test sign-in can't open the hosted database", () => {
  delete shared.socratesStorage;
  const { DATABASE_URL, NODE_TEST_CONTEXT } = process.env;
  process.env.DATABASE_URL = "postgres://nobody@localhost:1/none";
  delete process.env.NODE_TEST_CONTEXT;
  try {
    assert.throws(() => storage(), /test sign-in/);
  } finally {
    if (DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = DATABASE_URL;
    if (NODE_TEST_CONTEXT !== undefined) process.env.NODE_TEST_CONTEXT = NODE_TEST_CONTEXT;
  }
});

test("a lock is freed even if the process that was clearing it stopped too", async () => {
  const stopped = spawnSync(process.execPath, ["-e", ""]).pid;
  await fileStorage.write("count.json", "7");
  writeFileSync(".data/count.json.lock", `${stopped} ${Date.now()} first`);
  writeFileSync(".data/count.json.lock.first.broken", `${stopped} ${Date.now()} second`);
  assert.equal(await fileStorage.exclusive("count.json", inside => inside.read("count.json")), "7");
  assert.deepEqual(readdirSync(".data"), ["count.json"]);
});

test("a database that can't be reached isn't reported as a damaged interview", async () => {
  shared.socratesStorage = fileStorage;
  const { sessionId } = await startSession("alice", caseId);
  const down = new Error("connection lost");
  shared.socratesStorage = { ...fileStorage, find: () => Promise.reject(down) };
  await assert.rejects(report("alice", caseId, sessionId), down);
  const loop = { retest: { caseId, sessionId } } as Parameters<typeof retestSession>[1];
  await assert.rejects(retestSession("alice", loop), down);
  shared.socratesStorage = fileStorage;
  await fileStorage.write(`users/alice/interviews/${sessionId}/0.json`, "{}");
  await assert.rejects(report("alice", caseId, sessionId), DamagedInterviewError);
});

test("copying local files fills the database once and never replaces newer hosted data", async () => {
  await fileStorage.write("users/alice/settings.json", "local");
  await fileStorage.create("users/alice/interviews/1/0.json", "start");
  await fileStorage.log("users/alice/interviews/1/report-runs.jsonl", "run 1");
  const drill = randomUUID();
  await fileStorage.create(`users/alice/attempts/${drill}.json`, "answer");
  await fileStorage.write("users/alice/profile.json", "before the move");
  await fileStorage.write("users/bob/settings.json", "typed on this computer by someone else");
  await fileStorage.write("spend.json", "today");
  const database = databaseStorage(inMemory(pg));
  const copy = () => copyFiles(database, ["alice"]);
  mkdirSync(".data/interviews", { recursive: true });
  await assert.rejects(copy(), /Sign in once/);
  rmSync(".data/interviews", { recursive: true });
  await database.write("users/alice/profile.json", "without the local interviews");
  assert.deepEqual(await copy(), { copied: 4, kept: 0, skippedStudents: 1 });
  assert.equal(await database.read("users/alice/profile.json"), null);
  assert.deepEqual(await database.find("users/bob"), []);
  await database.write("users/alice/settings.json", "changed on the site");
  assert.deepEqual(await copy(), { copied: 0, kept: 4, skippedStudents: 1 });
  assert.deepEqual((await pg.query("select line from log_lines")).rows, []);
  assert.equal(await database.read("users/alice/settings.json"), "changed on the site");
  assert.equal(await database.read("users/alice/interviews/1/0.json"), "start");
  assert.equal(await database.read("spend.json"), "today");
  // The same interview went on in both places: the hosted one stays as it is, without turns from this computer.
  await database.write("users/alice/interviews/1/1.json", "hosted answer");
  await fileStorage.write("users/alice/interviews/1/1.json", "local answer");
  await fileStorage.write("users/alice/interviews/1/2.json", "local reply");
  assert.deepEqual(await copy(), { copied: 0, kept: 6, skippedStudents: 1 });
  assert.equal(await database.read("users/alice/interviews/1/1.json"), "hosted answer");
  assert.equal(await database.read("users/alice/interviews/1/2.json"), null);
});
