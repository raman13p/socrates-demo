export type TranscriptionMode = "web-speech" | "chunked-server";

export interface BrowserSpeechResultAlternative {
  readonly transcript: string;
}

export interface BrowserSpeechResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechResultAlternative | undefined;
}

export interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: BrowserSpeechResult | undefined;
  };
}

export interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string;
}

export interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
};

export function getSpeechRecognitionCtor(win: Window): SpeechRecognitionCtor | null {
  const speechWindow = win as SpeechWindow;
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

export function isIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/i.test(userAgent)) return true;
  // iPadOS Safari reports a Macintosh desktop UA with touch points.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function chooseTranscriptionMode(options: {
  hasSpeechRecognition: boolean;
  userAgent: string;
  maxTouchPoints?: number;
  forceFallback?: boolean;
}): TranscriptionMode {
  if (options.forceFallback || !options.hasSpeechRecognition) return "chunked-server";
  if (isIosDevice(options.userAgent, options.maxTouchPoints ?? 0)) return "chunked-server";
  return "web-speech";
}

export function mergeTranscript(base: string, addition: string, maxLength = 5000): string {
  const left = base.trim();
  const right = addition.trim();
  const joined = [left, right].filter(Boolean).join(" ");
  return joined.length <= maxLength ? joined : joined.slice(0, maxLength).trimEnd();
}

/** Puts spoken words into the draft at `at`, and says where they end. */
export function insertWords(draft: string, at: number, words: string) {
  const added = words.trim();
  if (!added) return { text: draft, end: at };
  const head = [draft.slice(0, at).trimEnd(), added].filter(Boolean).join(" ");
  const rest = draft.slice(at);
  const tail = !rest.trim() ? "" : /^\s/.test(rest) ? rest : ` ${rest}`;
  return { text: head + tail, end: head.length };
}

/** Where a place in the draft is after the student has edited it. */
export function movePlace(at: number, before: string, after: string) {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  if (at <= start) return at;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  // Inside the edited part, it moves behind the edit.
  return after.length - Math.min(end, before.length - at);
}

export function combineDraftAndInterim(draft: string, interim: string): string {
  const left = draft.trimEnd();
  const right = interim.trim();
  if (!left) return right;
  if (!right) return left;
  return `${left} ${right}`;
}

export function resampleTo16k(samples: Float32Array, fromSampleRate: number): Float32Array {
  if (samples.length === 0 || !Number.isFinite(fromSampleRate) || fromSampleRate <= 0) {
    return new Float32Array(0);
  }
  const targetRate = 16000;
  if (Math.round(fromSampleRate) === targetRate) return samples;
  const ratio = fromSampleRate / targetRate;
  const length = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const pos = i * ratio;
    const index = Math.floor(pos);
    const frac = pos - index;
    const a = samples[index] ?? 0;
    const b = samples[Math.min(index + 1, samples.length - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}
