# Socrates

**A live AI interviewer that acts like your case-prep buddy, with more structure.** Students talk or type through a business case, sketch their structure on a whiteboard, and get a report on how they reasoned.

**Live demo:** https://socrates-demo-theta.vercel.app (choose "Try the demo", no account needed)

> Still being built: what you see here is not the complete version.

![The interview room](docs/interview.png)

## What it does

- **Interviews that adapt.** The interviewer follows what the student says, reveals facts only when they are asked for, and probes weak reasoning. It never hands over the answer.
- **Voice or typing.** Speech in and out, with live transcription.
- **Whiteboard.** Boxes and arrows, stored in a form the interviewer and the grader can read.
- **Reports.** Structure, maths, hypotheses and synthesis, next to a worked reference approach once the case is finished.
- **Metrics after every case.** Numbers such as maths accuracy, hints used, time per stage and share of talking, next to graded skills such as structure and synthesis.
- **Streaks and standing.** Practice streaks, strengths and trends across cases. Once at least 20 students have enough interviews, strong areas also show a Top 20%, 10%, 5% or 1% band. There is no named leaderboard yet.
- **Recommendations.** The next case is picked from the student's weakest skills, recent scores and the cases already tried, with a plain reason.
- **Fix and retest.** The weakest skill becomes a short exercise, then a new case.
- **Learn.** Short lessons on frameworks and concepts for consulting and product management.

## This is a demo version

Socrates is a private project for students at IIM Bangalore, so its own repository is private. This repository is a demo version of it: the working app, the lessons and 20 cases.

10 consulting and 10 product management. **The other 683 cases in the library are hidden for demo purposes** and are not in this repository.

## How it works

| Part | Where |
| --- | --- |
| Interview engine: one saved turn at a time, safe to retry | `src/interview/engine.ts` |
| Guard: checks every model reply for leaked facts, numbers and answers before the student sees it | `src/interview/guard.ts` |
| Rules: the safe reply used when no model is available | `src/interview/rules.ts` |
| Model layer: any Claude, GPT or Gemini model per task, chosen by environment variable, with spending limits | `src/lib/llm/` |
| Reports and grading | `src/interview/report.ts`, `src/evaluator/` |
| Cases, interview plans and lessons, as plain text | `content/` |

Two ideas run through the code: **known numbers are computed in code, not by the model**, and **model output is untrusted** until it has been validated and checked by the guard.

Built with Next.js 16, TypeScript, the Vercel AI SDK, Auth.js and Postgres, using AI coding tools.

## Run it

```bash
npm install
cp .env.example .env.local   # set DEMO_MODE=true for guest sign-in; AI keys are optional
npm run dev                  # http://localhost:3210
```

Without AI keys the site runs in **practice mode**: the interviewer uses prepared replies and the report leaves out model grading.

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

To host it, create a Postgres database with `db/001_documents.sql` and set `AUTH_SECRET`, `DATABASE_URL` and `DATABASE_CA` (see `.env.example`).

## Case material

The cases are based on casebooks from IIM Ahmedabad and IIM Bangalore, used with permission for this demo. Please don't republish them.
