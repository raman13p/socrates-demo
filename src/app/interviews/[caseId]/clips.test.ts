import assert from "node:assert/strict";
import { test } from "node:test";
import { afterSettling, backupStep, browserStalled, clipDone, cutsWord, finalWordsCover, hasMoreThan, hearVoice, holdsSpeech, joinSound, leavesOut, moreWasSaid, newClip, pcmReader, splitAtQuiet, splitTail, wasSpoken, withoutRepeat, wordsAfter, wordsSpokenAt } from "./clips";

const clip = (firstVoiceAt: number | null, lastVoiceAt: number | null) => ({ ...newClip(0), firstVoiceAt, lastVoiceAt, voicedMs: 2_000 });

test("a recording ends at a pause, not in the middle of a word", () => {
  assert.equal(clipDone(clip(500, 4_900), 5_000), false);
  assert.equal(clipDone(clip(500, 4_900), 5_600), true);
  // A pause right after a few words waits for more, because short clips transcribe badly.
  assert.equal(clipDone(clip(500, 1_000), 2_000), false);
});

test("a student who never pauses is still transcribed, and silence never piles up", () => {
  assert.equal(clipDone(clip(100, 14_890), 14_900), false);
  assert.equal(clipDone(clip(100, 15_090), 15_100), true);
  // Its last sound goes with the next recording if it may be half a word.
  assert.equal(cutsWord(clip(100, 15_090), 15_100), true);
  assert.equal(cutsWord(clip(100, 14_800), 15_100), false);
  // Nine seconds of thinking first don't count as talking.
  assert.equal(clipDone(clip(9_000, 15_990), 16_000), false);
  assert.equal(clipDone(clip(9_000, 23_900), 24_100), true);
  // The server takes up to 30 seconds.
  assert.equal(clipDone(clip(14_000, 24_990), 25_000), true);
  assert.equal(clipDone(clip(null, null), 9_900), false);
  assert.equal(clipDone(clip(null, null), 10_000), true);
});

test("recordings take over from a browser that misses words, and never grow past what the server takes", () => {
  const silent = { heard: false, hasInterim: false };
  const working = { heard: true, hasInterim: false };
  // Thinking for a long time first doesn't make the recording long.
  assert.equal(backupStep(clip(null, null), 9_900, silent), "keep");
  assert.equal(backupStep(clip(null, null), 10_000, silent), "restart");
  assert.equal(backupStep(clip(1_000, 4_900), 4_900, silent), "keep");
  assert.equal(backupStep(clip(1_000, 5_000), 5_000, silent), "take-over");
  assert.equal(backupStep(clip(1_000, 24_900), 24_900, { heard: true, hasInterim: true }), "keep");
  assert.equal(backupStep(clip(1_000, 25_000), 25_000, { heard: true, hasInterim: true }), "take-over");
  // A working browser that says nothing about real speech missed it. A short "minus ten" counts, a click doesn't.
  assert.equal(backupStep(clip(1_000, 3_000), 6_900, working), "keep");
  assert.equal(backupStep(clip(1_000, 3_000), 7_000, working), "take-over");
  assert.equal(backupStep({ ...clip(1_000, 1_200), voicedMs: 200 }, 5_200, working), "take-over");
  assert.equal(backupStep({ ...clip(1_000, 1_000), voicedMs: 100 }, 5_200, working), "restart");
  // One that stops answering while the student goes on talking is replaced too.
  assert.equal(backupStep({ ...clip(1_000, 9_000), sinceResultMs: 4_000 }, 9_000, { heard: true, hasInterim: true }), "take-over");
  assert.equal(backupStep({ ...clip(1_000, 9_000), sinceResultMs: 3_000 }, 9_000, working), "keep");
  assert.equal(wasSpoken({ ...clip(1_000, 1_200), voicedMs: 200 }), false);
});

test("sound that arrives split in the middle of a sample plays the same", () => {
  const bytes = new Uint8Array(new Int16Array([0, 16384, -32768, 8192]).buffer);
  const whole = [...pcmReader()(bytes)];
  assert.deepEqual(whole, [0, 0.5, -1, 0.25]);
  const read = pcmReader();
  assert.deepEqual([...read(bytes.slice(0, 3)), ...read(bytes.slice(3, 4)), ...read(bytes.slice(4))], whole);
});

test("the browser has stalled when speech goes on without new words", () => {
  const spoken = newClip(0);
  for (let now = 100; now <= 3_000; now += 100) hearVoice(spoken, now, 100);
  assert.equal(browserStalled(spoken, 1_900), true);
  assert.equal(browserStalled(spoken, 2_500), false);
  // A short phrase after a pause counts too, a click doesn't.
  hearVoice(spoken, 4_000, 100);
  assert.equal(browserStalled(spoken, 3_500), false);
  hearVoice(spoken, 4_100, 100);
  assert.equal(browserStalled(spoken, 3_500), true);
  assert.equal(browserStalled(spoken, 4_050), false);
  assert.equal(browserStalled(newClip(0), 0), false);
});

test("words that settle late don't take the next phrase with them", () => {
  const working = { heard: true, hasInterim: false };
  const talk = (...times: number[]) => {
    const spoken = newClip(0);
    for (const now of times) hearVoice(spoken, now, 100);
    return spoken;
  };
  assert.equal(afterSettling(newClip(0), 1_000, 1), null);
  // One phrase, now quiet: the words were all of it.
  assert.equal(afterSettling(talk(100, 200, 300), 800, 1), null);
  // A second phrase began after a pause, and ended before the first one's words came.
  const second = afterSettling(talk(100, 200, 1_100, 1_200), 1_800, 2);
  assert.equal(second?.firstVoiceAt, 1_100);
  assert.equal(second && backupStep(second, 5_200, working), "take-over");
  // Still talking: only what follows is new.
  const going = afterSettling(talk(100, 200, 300), 400, 1);
  assert.equal(going && backupStep(going, 5_000, working), "restart");
  if (going) for (const now of [500, 600]) hearVoice(going, now, 100);
  assert.equal(going && backupStep(going, 5_000, working), "take-over");
});

test("finished words that arrive late count from when they were spoken", () => {
  assert.equal(wordsSpokenAt(9_000, false, 3_000, 0), 3_000);
  assert.equal(wordsSpokenAt(9_000, false, 3_000, 4_000), 4_000);
  assert.equal(wordsSpokenAt(9_000, false, 0, 0), 9_000);
  // Live words from a voice too quiet for the meter are being spoken now.
  assert.equal(wordsSpokenAt(9_000, true, 3_000, 0), 9_000);
  assert.equal(wordsSpokenAt(9_000, true, 8_000, 0), 8_000);
});

test("a transcript adds only what comes after the words already in the draft", () => {
  assert.equal(wordsAfter("Profit fell by 10%. Costs are flat.", "profit fell by 10%").words, "Costs are flat.");
  // The two transcripts split a number differently.
  assert.equal(wordsAfter("Sales are 200 units a day. Price is up.", "Sales are two hundred units a day").words, "Price is up.");
  assert.equal(wordsAfter("First sentence.", "First sentence.").words, "");
  // Words that can't be lined up are kept for the student to check.
  assert.equal(wordsAfter("Revenue is 10%. Don't expand.", "Revenue is ten percent").words, "10%. Don't expand.");
  assert.equal(wordsAfter("Something else entirely now", "First sentence.").words, "Something else entirely now");
  assert.equal(hasMoreThan("Revenue is 10%. Don't expand.", "Revenue is ten percent"), true);
  assert.equal(hasMoreThan("Revenue is 10%.", "Revenue is ten percent"), false);
  assert.equal(hasMoreThan("First sentence.", "First sentence."), false);
  assert.equal(hasMoreThan("We should not acquire.", "We should acquire"), true);
  assert.equal(hasMoreThan("Revenue was 5,000.", "Revenue was 5"), true);
  assert.equal(hasMoreThan("We sold two hundred units.", "We sold 200 units"), false);
});

test("the browser's last words are trusted when there are enough of them for what was said", () => {
  const spoken = newClip(0);
  for (let now = 100; now <= 3_000; now += 100) hearVoice(spoken, now, 100);
  // Its first result came as the microphone closed, with everything.
  assert.equal(finalWordsCover(spoken, 0, 7), true);
  assert.equal(finalWordsCover(spoken, 0, 1), false);
  // It only settled words it had already shown.
  assert.equal(finalWordsCover(spoken, 1_500, 0), false);
  assert.equal(finalWordsCover(spoken, 1_500, 2), true);
});

test("a transcript without new words is complete when the browser had nothing more either", () => {
  const spoken = newClip(0);
  for (let now = 100; now <= 1_000; now += 100) hearVoice(spoken, now, 100);
  for (let now = 2_000; now <= 3_500; now += 100) hearVoice(spoken, now, 100);
  // One result settles both phrases, though the second looks unsettled.
  spoken.sinceResultMs = 0;
  const rest = afterSettling(spoken, 4_000, 4);
  assert.ok(rest && wasSpoken(rest));
  assert.equal(moreWasSaid(rest, ""), false);
  assert.equal(moreWasSaid(rest, "Second sen"), true);
  // Even a short last word the browser showed can change the answer.
  assert.equal(moreWasSaid(newClip(0), "no"), true);
  for (let now = 5_000; now <= 6_000; now += 100) hearVoice(rest, now, 100);
  assert.equal(moreWasSaid(rest, ""), true);
});

test("a result too short for what was said keeps the recording", () => {
  const spoken = newClip(0);
  for (let now = 100; now <= 5_000; now += 100) hearVoice(spoken, now, 100);
  assert.equal(afterSettling(spoken, 5_500, 2), spoken);
  assert.equal(afterSettling(spoken, 5_500, 9), null);
});

test("a transcript that leaves out what the browser had shown isn't complete", () => {
  assert.equal(leavesOut("Revenue fell", "Revenue fell by fifteen percent"), true);
  assert.equal(leavesOut("Revenue fell by", "Revenue fell by fifteen percent"), true);
  assert.equal(leavesOut("We should acquire", "We should not acquire"), true);
  assert.equal(leavesOut("We should acquire", "We shouldn’t acquire"), true);
  assert.equal(leavesOut("We shouldn't acquire", "We shouldn’t acquire"), false);
  assert.equal(leavesOut("Sales fell from twenty to", "Sales fell from twenty to one"), true);
  assert.equal(leavesOut("Sales fell from 21 to 1", "Sales fell from twenty one to one"), false);
  assert.equal(leavesOut("We shouldn't acquire", "we should not acquire"), false);
  assert.equal(leavesOut("Revenue fell by 15%.", "revenue fell by fifteen percent"), false);
  assert.equal(leavesOut("15%", "fifteen percent"), false);
  assert.equal(leavesOut("I'd look at the costs first.", "I would look at the cost first"), false);
  assert.equal(leavesOut("Revenue fell from 20", "Revenue fell from 20 to 10"), true);
  assert.equal(leavesOut("Revenue fell from 20 to 10.", "revenue fell from twenty to ten"), false);
  assert.equal(leavesOut("It sold 1,250 units", "it sold one thousand two hundred and fifty units"), false);
  assert.equal(leavesOut("About 2.5 lakh", "about two point five lakh"), false);
  assert.equal(leavesOut("Revenue is five", "revenue is five crore"), true);
  assert.equal(leavesOut("Revenue is ₹5 crore", "revenue is five crore"), false);
  assert.equal(leavesOut("Revenue is ₹5cr", "revenue is five crore"), false);
  assert.equal(leavesOut("It fell by 10", "it fell by ten percent"), true);
  assert.equal(leavesOut("It costs ₹50,000", "it costs fifty thousand"), false);
  assert.equal(leavesOut("Revenue was 5", "Revenue was 5,000"), true);
  assert.equal(leavesOut("Revenue was 5000 last year", "Revenue was 5,000 last year"), false);
  assert.equal(leavesOut("It was 50 in 2024", "it was two fifty in twenty twenty four"), true);
  assert.equal(leavesOut("It was 250 in 2024", "it was two fifty in twenty twenty four"), false);
  assert.equal(leavesOut("It is 1.2 lakh, or 120,000", "it is 120000 or one point two lakh"), false);
  assert.equal(leavesOut("growth is five percent", "growth is minus five percent"), true);
  assert.equal(leavesOut("Growth is -5%.", "growth is minus five percent"), false);
  assert.equal(leavesOut("It is 10-15 days", "it is 10 to 15 days"), false);
  // The browser hadn't heard the whole number yet.
  assert.equal(leavesOut("Profit fell by 10%", "Profit fell by ten per"), false);
  assert.equal(leavesOut("Sales were 25", "sales were twenty"), false);
  // It may correct itself, but not lose the size of a number.
  assert.equal(leavesOut("Sales were 15 last year", "Sales were 50 last year"), true);
  assert.equal(leavesOut("Sales were 15 last year", "Sales were 50 last year", true), false);
  assert.equal(leavesOut("Sales were 5 last year", "Sales were 5,000 last year", true), true);
  assert.equal(leavesOut("Anything", ""), false);
});

test("a long recording is cut where nobody is speaking", () => {
  const rate = 1_000;
  const sound = new Float32Array(50 * rate).fill(0.5);
  sound.fill(0, 25 * rate, 25.3 * rate);
  const parts = splitAtQuiet(sound, 28 * rate, rate);
  assert.equal(parts.reduce((sum, part) => sum + part.length, 0), sound.length);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].length > 25 * rate && parts[0].length < 25.3 * rate);
});

test("each part of a long recording is checked for speech by itself", () => {
  const sound = new Float32Array(16_000 * 3);
  assert.equal(holdsSpeech(sound, 0.025), false);
  assert.equal(holdsSpeech(sound.fill(0.5, 0, 8_000), 0.025), false);
  assert.equal(holdsSpeech(sound.fill(0.5, 0, 16_000), 0.025), true);
});

test("a word at the end of a full recording goes to the next one whole", () => {
  const rate = 1_000;
  const sound = new Float32Array(15 * rate).fill(0.5);
  sound.fill(0, 13 * rate, 13.2 * rate);
  const { head, tail } = splitTail(sound, rate);
  assert.ok(head.length >= 13 * rate && head.length <= 13.2 * rate);
  const next = joinSound(tail, new Float32Array(rate).fill(0.25));
  assert.equal(head.length + next.length, 16 * rate);
  assert.equal(next.at(-1), 0.25);
  assert.equal(joinSound(null, sound), sound);
  assert.equal(withoutRepeat("We look at the costs of manufacturing", "costs of manufacturing. Then price."), "Then price.");
  assert.equal(withoutRepeat("We look at costs", "Then price."), "Then price.");
});
