import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseTranscriptionMode,
  combineDraftAndInterim,
  insertWords,
  mergeTranscript,
  movePlace,
  resampleTo16k,
} from "./liveSpeech";

test("chooseTranscriptionMode uses web-speech on Chrome desktop and chunked-server on Safari iOS or missing API", () => {
  const chromeUa = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
  const iosSafariUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1";

  assert.equal(chooseTranscriptionMode({ hasSpeechRecognition: true, userAgent: chromeUa }), "web-speech");
  assert.equal(chooseTranscriptionMode({ hasSpeechRecognition: false, userAgent: chromeUa }), "chunked-server");
  assert.equal(chooseTranscriptionMode({ hasSpeechRecognition: true, userAgent: iosSafariUa }), "chunked-server");
  assert.equal(
    chooseTranscriptionMode({ hasSpeechRecognition: true, userAgent: chromeUa, maxTouchPoints: 5 }),
    "chunked-server",
  );
  assert.equal(
    chooseTranscriptionMode({ hasSpeechRecognition: true, userAgent: chromeUa, forceFallback: true }),
    "chunked-server",
  );
});

test("mergeTranscript and combineDraftAndInterim join cleanly and respect max length", () => {
  assert.equal(mergeTranscript("", "Let's break down revenue."), "Let's break down revenue.");
  assert.equal(mergeTranscript("Revenue first.", "Then costs."), "Revenue first. Then costs.");
  assert.equal(mergeTranscript("abc", "defgh", 6), "abc de");
  assert.equal(combineDraftAndInterim("Fixed costs", "and variable"), "Fixed costs and variable");
  assert.equal(combineDraftAndInterim("", "interim words"), "interim words");
});

test("resampleTo16k downsamples higher sample rates and handles invalid rates", () => {
  const input = new Float32Array(48000).fill(0.25);
  const resampled = resampleTo16k(input, 48000);
  assert.equal(resampled.length, 16000);
  assert.ok(Math.abs(resampled[0] - 0.25) < 1e-6);

  const passthrough = new Float32Array([0.1, -0.2]);
  assert.equal(resampleTo16k(passthrough, 16000), passthrough);
  assert.equal(resampleTo16k(new Float32Array([0.1]), 0).length, 0);
  assert.equal(resampleTo16k(new Float32Array(0), 44100).length, 0);
});

test("spoken words go in where they were said, ahead of what was typed since", () => {
  assert.deepEqual(insertWords("", 0, "part 1."), { text: "part 1.", end: 7 });
  assert.deepEqual(insertWords("Start.", 6, "part 1."), { text: "Start. part 1.", end: 14 });
  assert.deepEqual(insertWords("Start. typed", 6, "part 1."), { text: "Start. part 1. typed", end: 14 });
  assert.deepEqual(insertWords("typed", 0, "part 1."), { text: "part 1. typed", end: 7 });
  assert.deepEqual(insertWords("Start.", 6, "  "), { text: "Start.", end: 6 });
  // Nothing is cut off, however long the answer gets.
  const typed = "x".repeat(4_999);
  assert.equal(insertWords(typed, 0, "part 1.").text, `part 1. ${typed}`);
});

test("a place in the draft follows the student's edits", () => {
  assert.equal(movePlace(6, "Start.", "Start. typed"), 6);
  assert.equal(movePlace(6, "Start.", "Begin here."), 11);
  assert.equal(movePlace(6, "Start. typed", "Restart. typed"), 8);
  assert.equal(movePlace(6, "Start. typed", ""), 0);
});
