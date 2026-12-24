import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SILENCE_SECONDS,
  clampSilenceSeconds,
  createSilenceState,
  rmsLevel,
  stepSilence,
} from "./silence";

test("clampSilenceSeconds bounds values to 5-10 and defaults invalid input to 6", () => {
  assert.equal(clampSilenceSeconds(undefined), DEFAULT_SILENCE_SECONDS);
  assert.equal(clampSilenceSeconds(null), 6);
  assert.equal(clampSilenceSeconds(Number.NaN), 6);
  assert.equal(clampSilenceSeconds(Number.POSITIVE_INFINITY), 6);
  assert.equal(clampSilenceSeconds(0), 5);
  assert.equal(clampSilenceSeconds(4.4), 5);
  assert.equal(clampSilenceSeconds(5), 5);
  assert.equal(clampSilenceSeconds(6.6), 7);
  assert.equal(clampSilenceSeconds(10), 10);
  assert.equal(clampSilenceSeconds(42), 10);
});

test("auto-sends after N seconds of silence once speech and transcript exist", () => {
  let step = stepSilence(createSilenceState(7), { type: "mic_start" });
  assert.equal(step.state.phase, "listening");
  assert.equal(step.state.timeoutMs, 7000);

  // Silence before any speech does not start countdown
  step = stepSilence(step.state, { type: "audio_level", level: 0.005, now: 1000, hasTranscript: true });
  assert.equal(step.state.phase, "listening");
  assert.equal(step.shouldSend, false);

  // Speech detected
  step = stepSilence(step.state, { type: "audio_level", level: 0.12, now: 1200, hasTranscript: true });
  assert.equal(step.state.phase, "speaking");
  assert.equal(step.shouldSend, false);

  // Silence begins at t=2000
  step = stepSilence(step.state, { type: "audio_level", level: 0.005, now: 2000, hasTranscript: true });
  assert.equal(step.state.phase, "counting");
  assert.equal(step.state.remainingMs, 7000);
  assert.equal(step.state.progress, 0);
  assert.equal(step.shouldSend, false);

  // Halfway through countdown at t=5500
  step = stepSilence(step.state, { type: "tick", now: 5500, hasTranscript: true });
  assert.equal(step.state.phase, "counting");
  assert.equal(step.state.remainingMs, 3500);
  assert.equal(step.state.progress, 0.5);
  assert.equal(step.shouldSend, false);

  // Reaches N=7s at t=9000 -> auto-sends once
  step = stepSilence(step.state, { type: "tick", now: 9000, hasTranscript: true });
  assert.equal(step.state.phase, "sent");
  assert.equal(step.state.remainingMs, 0);
  assert.equal(step.state.progress, 1);
  assert.equal(step.shouldSend, true);

  // Subsequent ticks do not double-send
  step = stepSilence(step.state, { type: "tick", now: 12000, hasTranscript: true });
  assert.equal(step.shouldSend, false);
});

test("new speech or keep-talking button cancels an active countdown", () => {
  let state = stepSilence(createSilenceState(6), { type: "mic_start" }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.09, now: 1000, hasTranscript: true }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.002, now: 2000, hasTranscript: true }).state;
  state = stepSilence(state, { type: "tick", now: 5000, hasTranscript: true }).state;
  assert.equal(state.phase, "counting");
  assert.equal(state.remainingMs, 3000);

  // Resuming speech cancels countdown
  const resumed = stepSilence(state, { type: "audio_level", level: 0.08, now: 5200, hasTranscript: true });
  assert.equal(resumed.state.phase, "speaking");
  assert.equal(resumed.state.silenceStartedAt, null);
  assert.equal(resumed.state.remainingMs, 6000);
  assert.equal(resumed.shouldSend, false);

  // Silence starts again, then user clicks "Keep talking"
  state = stepSilence(resumed.state, { type: "audio_level", level: 0.001, now: 6000, hasTranscript: true }).state;
  state = stepSilence(state, { type: "tick", now: 9000, hasTranscript: true }).state;
  assert.equal(state.phase, "counting");

  const kept = stepSilence(state, { type: "cancel_countdown" });
  assert.equal(kept.state.phase, "listening");
  assert.equal(kept.state.hasSpeech, false);
  assert.equal(kept.shouldSend, false);

  // Continued silence after "Keep talking" stays paused until new speech arrives
  const stillSilent = stepSilence(kept.state, { type: "audio_level", level: 0.001, now: 20000, hasTranscript: true });
  assert.equal(stillSilent.state.phase, "listening");
  assert.equal(stillSilent.shouldSend, false);
});

test("typing cancels countdown and never auto-sends even when mic is active and silent", () => {
  let state = stepSilence(createSilenceState(5), { type: "mic_start" }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.1, now: 0, hasTranscript: true }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.001, now: 1000, hasTranscript: true }).state;
  assert.equal(state.phase, "counting");

  // User starts typing -> cancels countdown and blocks auto-send
  let step = stepSilence(state, { type: "typing_start" });
  assert.equal(step.state.typing, true);
  assert.equal(step.state.phase, "listening");
  assert.equal(step.shouldSend, false);

  // Silence and ticks while typing never trigger send
  step = stepSilence(step.state, { type: "audio_level", level: 0.001, now: 2000, hasTranscript: true });
  assert.equal(step.state.phase, "listening");
  assert.equal(step.shouldSend, false);

  step = stepSilence(step.state, { type: "tick", now: 30000, hasTranscript: true });
  assert.equal(step.shouldSend, false);

  // Typing without mic never auto-sends
  const typedOnly = stepSilence(createSilenceState(5), { type: "typing_start" });
  const ticked = stepSilence(typedOnly.state, { type: "tick", now: 60000, hasTranscript: true });
  assert.equal(ticked.shouldSend, false);
});

test("empty transcript never auto-sends and rmsLevel handles empty and active signals", () => {
  let state = stepSilence(createSilenceState(5), { type: "mic_start" }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.2, now: 0, hasTranscript: false }).state;
  const silent = stepSilence(state, { type: "audio_level", level: 0.001, now: 10000, hasTranscript: false });
  assert.equal(silent.state.phase, "listening");
  assert.equal(silent.shouldSend, false);

  assert.equal(rmsLevel([]), 0);
  assert.equal(rmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5])), 0.5);
});

test("late words for earlier speech leave the countdown alone, and new speech restarts it", () => {
  let state = stepSilence(createSilenceState(5), { type: "mic_start" }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.2, now: 1_000, hasTranscript: true }).state;
  state = stepSilence(state, { type: "audio_level", level: 0, now: 1_100, hasTranscript: true }).state;
  const late = stepSilence(state, { type: "transcript_activity", now: 1_000, hasTranscript: true }).state;
  assert.equal(late.silenceStartedAt, 1_100);
  assert.equal(stepSilence(late, { type: "tick", now: 6_100, hasTranscript: true }).shouldSend, true);
  assert.equal(stepSilence(state, { type: "transcript_activity", now: 2_000, hasTranscript: true }).state.phase, "speaking");
});

test("speech during a finished countdown starts it again from the last word", () => {
  let state = stepSilence(createSilenceState(5), { type: "mic_start" }).state;
  state = stepSilence(state, { type: "audio_level", level: 0.2, now: 0, hasTranscript: true }).state;
  state = stepSilence(state, { type: "audio_level", level: 0, now: 100, hasTranscript: true }).state;
  state = stepSilence(state, { type: "tick", now: 5_100, hasTranscript: true }).state;
  assert.equal(state.phase, "sent");
  state = stepSilence(state, { type: "speech_resumed", at: 7_000 }).state;
  assert.equal(stepSilence(state, { type: "tick", now: 11_900, hasTranscript: true }).shouldSend, false);
  assert.equal(stepSilence(state, { type: "tick", now: 12_000, hasTranscript: true }).shouldSend, true);
  const off = stepSilence(state, { type: "mic_stop" }).state;
  assert.equal(stepSilence(off, { type: "speech_resumed", at: 7_000 }).state.phase, "idle");
});
