import { rmsLevel } from "../silence";

const PAUSE_MS = 700; // a gap this long is between phrases, not inside a word
const TALKING_MS = 400; // silence shorter than this is still talking
const MIN_CLIP_MS = 3_000; // short clips cost a request each and transcribe badly
const MAX_TALK_MS = 15_000; // someone who never pauses still sees their words now and then
const BREATH_MS = 200; // between words, so the cut isn't inside one
const EMPTY_CLIP_MS = 10_000; // a clip nobody spoke in starts again, so it doesn't grow
const MAX_BACKUP_MS = 25_000; // a backup recording is still one the server takes
const RESULT_WAIT_MS = 4_000; // shorter than the shortest silence that sends an answer
const STALL_MS = 1_000; // live words normally follow speech sooner than this
const HEARD_MS = 200; // even "no" lasts this long, a click doesn't
const SPOKEN_MS = 1_000; // less sound than this can be a cough or a door

export interface Clip {
  startedAt: number;
  firstVoiceAt: number | null;
  lastVoiceAt: number | null;
  voicedMs: number;
  /** The latest phrase: when it began after a pause, and how much of it was voice. */
  phrase: { startedAt: number; voicedMs: number } | null;
  /** Voice since the browser's latest words. */
  sinceResultMs: number;
}

export function newClip(startedAt: number): Clip {
  return { startedAt, firstVoiceAt: null, lastVoiceAt: null, voicedMs: 0, phrase: null, sinceResultMs: 0 };
}

/** Counts `ms` of voice heard at `now`. */
export function hearVoice(clip: Clip, now: number, ms: number) {
  if (!clip.phrase || clip.lastVoiceAt === null || now - clip.lastVoiceAt >= PAUSE_MS) clip.phrase = { startedAt: now, voicedMs: 0 };
  clip.phrase.voicedMs += ms;
  clip.firstVoiceAt ??= now;
  clip.lastVoiceAt = now;
  clip.voicedMs += ms;
  clip.sinceResultMs += ms;
}

/**
 * The browser has settled some words. What it may not have reached yet: a phrase begun after a pause, or one
 * still being spoken. Null if there is none, so the recording can start again.
 */
export function afterSettling(clip: Clip, now: number, words: number): Clip | null {
  const { phrase, lastVoiceAt } = clip;
  if (!phrase || lastVoiceAt === null) return null;
  if (phrase.startedAt !== clip.firstVoiceAt) return { ...clip, firstVoiceAt: phrase.startedAt, voicedMs: phrase.voicedMs };
  // Too few words for all that was said, so the recording may hold ones the browser missed.
  if (now - lastVoiceAt >= TALKING_MS) return enoughWords(words, clip.voicedMs) ? null : clip;
  return { ...clip, firstVoiceAt: now, voicedMs: 0, phrase: { startedAt: now, voicedMs: 0 } };
}

/** Whether a recording may hold a word, so it is worth transcribing. */
export function mayHoldWords(clip: Clip) {
  return clip.voicedMs >= HEARD_MS;
}

/** Whether a recording surely held speech, so a transcript without words means something is missing. */
export function wasSpoken(clip: Clip) {
  return clip.voicedMs >= SPOKEN_MS;
}

/**
 * Whether a transcript with nothing beyond the settled words must have missed some: the browser had shown more, or
 * the student went on speaking. Without either, the browser and the transcript agree that there is no more.
 */
export function moreWasSaid(clip: Clip, interim: string) {
  return Boolean(interim) || clip.sinceResultMs >= SPOKEN_MS;
}

/** Whether the student said something after the browser's last words: a new phrase, or more of the same one. */
export function browserStalled({ firstVoiceAt, lastVoiceAt, phrase }: Clip, lastResultAt: number) {
  if (!phrase || lastVoiceAt === null) return false;
  const newPhrase = phrase.startedAt !== firstVoiceAt && phrase.startedAt > lastResultAt && phrase.voicedMs >= HEARD_MS;
  return newPhrase || lastVoiceAt - lastResultAt > STALL_MS;
}

/** Whether the words that arrived while the microphone closed are enough for what was said since the result before them. */
export function finalWordsCover(clip: Clip, lastResultAt: number, newWords: number) {
  const spokenMs = Math.min(clip.voicedMs, (clip.lastVoiceAt ?? 0) - lastResultAt);
  return newWords >= 1 && enoughWords(newWords, spokenMs);
}

/** Nobody speaks slower than a word a second for long. */
function enoughWords(words: number, spokenMs: number) {
  return words >= Math.floor(spokenMs / 1_000);
}

/** When to end a recording: at a pause, unless the student never pauses. */
export function clipDone(clip: Clip, now: number) {
  const age = now - clip.startedAt;
  if (clip.firstVoiceAt === null || clip.lastVoiceAt === null) return age >= EMPTY_CLIP_MS;
  const quietMs = now - clip.lastVoiceAt;
  return now - clip.firstVoiceAt >= MAX_TALK_MS || age >= MAX_BACKUP_MS || (age >= MIN_CLIP_MS && quietMs >= PAUSE_MS);
}

/** Whether a recording that ends now may end inside a word, so its last sound goes with the next one. */
export function cutsWord(clip: Clip, now: number) {
  return clip.lastVoiceAt !== null && now - clip.lastVoiceAt < BREATH_MS;
}

/**
 * What to do with the recording that backs up the browser's own speech recognition. It holds everything
 * said since the browser last settled some words, so recordings can take over without losing any.
 */
export function backupStep(clip: Clip, now: number, browser: { heard: boolean; hasInterim: boolean }): "keep" | "restart" | "take-over" {
  const age = now - clip.startedAt;
  if (clip.firstVoiceAt === null || clip.lastVoiceAt === null) return age >= EMPTY_CLIP_MS ? "restart" : "keep";
  if (age >= MAX_BACKUP_MS) return "take-over";
  // It worked earlier, but has returned nothing for all this talking.
  if (clip.sinceResultMs >= RESULT_WAIT_MS) return "take-over";
  if (browser.hasInterim) return "keep";
  // Some browsers offer speech recognition that never returns a word.
  if (!browser.heard) return now - clip.firstVoiceAt >= RESULT_WAIT_MS ? "take-over" : "keep";
  if (now - clip.lastVoiceAt < RESULT_WAIT_MS) return "keep";
  return mayHoldWords(clip) ? "take-over" : "restart";
}

/**
 * When the words in a browser result were spoken, for the silence countdown. Words that are still changing are being
 * spoken now. Finished words can come seconds late, so they count from the last voice or live words.
 */
export function wordsSpokenAt(now: number, live: boolean, voiceAt: number, liveWordsAt: number) {
  if (live) return now - voiceAt < RESULT_WAIT_MS ? voiceAt : now;
  // A voice too quiet for the meter, from a browser that shows no live words, leaves only the result itself.
  return Math.max(voiceAt, liveWordsAt) || now;
}

/**
 * What a recording's transcript adds to words the draft already has. The two transcripts can differ a little, so the
 * last few of those words are looked up near where they should be. If the very last ones differ, the transcript is
 * kept from the last place where the two agree: a word said twice can be deleted, a lost one can't be seen.
 */
export function wordsAfter(transcript: string, known: string) {
  const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const said = transcript.trim().split(/\s+/).filter(Boolean);
  const before = known.trim().split(/\s+/).filter(Boolean);
  for (let agreed = before.length; agreed > 0; agreed--) {
    for (let count = Math.min(3, agreed); count > 0; count--) {
      const tail = before.slice(agreed - count, agreed).map(plain).join(" ");
      const ends = said.map((_, i) => i + 1)
        .filter(end => end >= count && Math.abs(end - agreed) <= 3 && said.slice(end - count, end).map(plain).join(" ") === tail)
        .sort((a, b) => agreed < before.length ? a - b : Math.abs(a - agreed) - Math.abs(b - agreed));
      if (ends.length) return { words: said.slice(ends[0]).join(" "), unmatched: before.length - agreed };
    }
  }
  return { words: said.join(" "), unmatched: before.length };
}

/** Whether a transcript has more in it than the known words, even if it spells some of those differently. */
export function hasMoreThan(transcript: string, known: string) {
  const { words, unmatched } = wordsAfter(transcript, known);
  if (words.split(/\s+/).filter(Boolean).length > unmatched) return true;
  // The extra word can be in the middle: "should not acquire" against "should acquire".
  const said = wordsAndNumbers(transcript);
  const before = wordsAndNumbers(known);
  return said.plain + said.numbers.length > before.plain + before.numbers.length ||
    // Or a number is another one: "5,000" against "5".
    said.numbers.some(number => !before.numbers.some(other => other.value === number.value && other.percent === number.percent));
}

const NUMBER_WORDS = new Map([
  ..."zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
    .split(" ").map((word, value): [string, number] => [word, value]),
  ..."twenty thirty forty fifty sixty seventy eighty ninety".split(" ").map((word, i): [string, number] => [word, (i + 2) * 10]),
]);
const SCALES: [RegExp, number][] = [
  [/^(?:thousand|k)$/, 1e3], [/^(?:lakhs?|lacs?|l)$/, 1e5], [/^(?:crores?|cr)$/, 1e7], [/^(?:millions?|mn|m)$/, 1e6], [/^(?:billions?|bn|b)$/, 1e9],
];
const scaleOf = (word: string) => SCALES.find(([written]) => written.test(word))?.[1];
const NEGATION = /^(?:not|no|never|none|nothing|nobody|neither|nor|without|cannot|\p{L}+n't)$/u;
const FILLER = /^(?:um+|uh+|er+|ah+|hm+|like|so|well|okay|ok|the|a|an)$/;

interface SpokenNumber {
  value: number;
  percent: boolean;
  /** At the very end, so the browser may not have heard all of it yet. */
  last: boolean;
}

/** The plain words, the "not"s and the numbers in a text. "Five crore" and "5 cr" are the same number. */
function wordsAndNumbers(text: string) {
  const words = text.toLowerCase().replace(/’/g, "'").replace(/(^|\s)[-−–](?=[₹$€£]?\d)/g, "$1minus ").replace(/(\d),(?=\d)/g, "$1").replace(/(\d)(?=(?:k|l|cr|mn?|bn?)\b)/g, "$1 ")
    .replace(/%/g, " percent ").replace(/\bper cent\b/g, "percent").split(/[^\p{L}\p{N}.']+/u)
    .map(word => word.replace(/^[.']+|[.']+$/g, "")).filter(Boolean);
  const numbers: SpokenNumber[] = [];
  let plain = 0;
  let i = 0;
  const valueAt = (at: number) => NUMBER_WORDS.get(words[at] ?? "");
  while (i < words.length) {
    const negative = /^(?:minus|negative)$/.test(words[i]) && (/^\d/.test(words[i + 1] ?? "") || valueAt(i + 1) !== undefined);
    if (negative) i++;
    const digits = /^\d+(?:\.\d+)?$/.test(words[i]) ? Number(words[i]) : undefined;
    const first = digits ?? valueAt(i);
    const bare = first === undefined && (words[i] === "hundred" || /^(?:thousand|lakh|crore|million|billion)$/.test(words[i]));
    if (first === undefined && !bare) {
      if (!FILLER.test(words[i])) plain++;
      i++;
      continue;
    }
    let total = 0;
    let group = first ?? 1;
    let spelled = digits === undefined;
    if (!bare) i++;
    for (; i < words.length; i++) {
      const word = words[i];
      const next = valueAt(i);
      const scale = scaleOf(word);
      if (word === "hundred") group = (group || 1) * 100;
      else if (scale) {
        if (group === 0 && total) total *= scale;
        else total += group * scale;
        group = 0;
        spelled = true;
      } else if (word === "point" && valueAt(i + 1) !== undefined) {
        let decimals = "";
        for (; (valueAt(i + 1) ?? 10) < 10; i++) decimals += valueAt(i + 1);
        group += Number(`0.${decimals || "0"}`);
      } else if (word === "and" && valueAt(i + 1) !== undefined && (words[i - 1] === "hundred" || scaleOf(words[i - 1]))) continue;
      else if (next !== undefined && spelled) {
        if (group % 100 === 0 || (next < 10 && group % 10 === 0 && group % 100 >= 20)) group += next;
        // "Twenty twenty four" and "two fifty" leave out the "hundred".
        else if (next >= 10 && group < 100) group = group * 100 + next;
        else break;
      } else break;
    }
    const percent = words[i] === "percent";
    if (percent) i++;
    numbers.push({ value: Number((total + group).toPrecision(12)) * (negative ? -1 : 1), percent, last: i === words.length || (i === words.length - 1 && words[i] === "per") });
  }
  return { plain, numbers, negations: words.filter(word => NEGATION.test(word)).length };
}

/**
 * Whether a transcript leaves out words the browser had shown. One may be a word heard differently, but not a "not"
 * or a number. The browser may correct a number it had shown itself, as long as it doesn't lose its size.
 */
export function leavesOut(transcript: string, shown: string, byBrowser = false) {
  const said = wordsAndNumbers(transcript);
  const before = wordsAndNumbers(shown);
  const left = [...said.numbers];
  const lostNumber = before.numbers.some(({ value, percent, last }) => {
    const same = (number: SpokenNumber) => number.value === value && (number.percent || !percent);
    let at = left.findIndex(same);
    if (at < 0 && (last || byBrowser)) at = left.findIndex(number => number.value < 0 === value < 0 &&
      Math.abs(number.value) >= Math.abs(value) / (byBrowser ? 9 : 1) && (number.percent || !percent));
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
  return lostNumber || said.negations < before.negations || before.plain - said.plain > Math.max(1, before.plain * 0.15);
}

/** Cuts a recording into parts of at most `max` samples, each at the quietest moment near its end, so no word is cut in half. */
export function splitAtQuiet(samples: Float32Array, max: number, rate = 16_000) {
  const gap = rate / 5;
  const step = rate / 50;
  const parts: Float32Array[] = [];
  let start = 0;
  while (samples.length - start > max) {
    let cut = start + max;
    let quietest = Infinity;
    for (let from = start + max - gap; from >= start + max - rate * 5 && from > start; from -= step) {
      let loudness = 0;
      for (let i = from; i < from + gap; i++) loudness += samples[i] ** 2;
      if (loudness < quietest) {
        quietest = loudness;
        cut = from + gap / 2;
      }
    }
    parts.push(samples.subarray(start, cut));
    start = cut;
  }
  return [...parts, samples.subarray(start)];
}

/** Splits off the end of a recording at its quietest moment, to go in front of the next one. */
export function splitTail(samples: Float32Array, rate = 16_000) {
  const [head, tail] = splitAtQuiet(samples, samples.length - 1, rate);
  return { head, tail };
}

/** Takes the words off the front that the text before already ends with, for sound that was transcribed twice. */
export function withoutRepeat(before: string, text: string) {
  const plain = (words: string[]) => words.map(word => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")).join(" ");
  const said = before.trim().split(/\s+/);
  const next = text.trim().split(/\s+/);
  for (let count = Math.min(20, said.length, next.length); count > 0; count--) {
    if (plain(said.slice(-count)) === plain(next.slice(0, count))) return next.slice(count).join(" ");
  }
  return text;
}

export function joinSound(first: Float32Array | null, second: Float32Array) {
  if (!first?.length) return second;
  const joined = new Float32Array(first.length + second.length);
  joined.set(first);
  joined.set(second, first.length);
  return joined;
}

/** Whether part of a recording surely holds speech, at the same loudness and length as while it was recorded. */
export function holdsSpeech(samples: Float32Array, threshold: number, rate = 16_000) {
  const size = rate / 10;
  let voicedMs = 0;
  for (let from = 0; from + size <= samples.length; from += size) {
    if (rmsLevel(samples.subarray(from, from + size)) >= threshold) voicedMs += 100;
  }
  return voicedMs >= SPOKEN_MS;
}

/** Turns raw 16-bit little-endian bytes into samples. A chunk can end in the middle of a sample, so its last byte is kept. */
export function pcmReader() {
  let left = new Uint8Array(0);
  return (chunk: Uint8Array) => {
    const bytes = new Uint8Array(left.length + chunk.length);
    bytes.set(left);
    bytes.set(chunk, left.length);
    const count = bytes.length >> 1;
    left = bytes.slice(count * 2);
    const view = new DataView(bytes.buffer);
    return Float32Array.from({ length: count }, (_, i) => view.getInt16(i * 2, true) / 32768);
  };
}
