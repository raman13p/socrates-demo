export const MIN_SILENCE_SECONDS = 5;
export const MAX_SILENCE_SECONDS = 10;
export const DEFAULT_SILENCE_SECONDS = 6;
export const DEFAULT_SPEECH_THRESHOLD = 0.025;

// Gaps between words and sentences are shorter than this, so the countdown stays hidden for them.
export const COUNTDOWN_SHOWN_AFTER_MS = 1500;

export type SilencePhase = "idle" | "listening" | "speaking" | "counting" | "sent";

export interface SilenceState {
  phase: SilencePhase;
  timeoutMs: number;
  silenceStartedAt: number | null;
  remainingMs: number;
  progress: number;
  hasSpeech: boolean;
  typing: boolean;
  micActive: boolean;
}

export type SilenceEvent =
  | { type: "mic_start" }
  | { type: "mic_stop" }
  | { type: "audio_level"; level: number; now: number; hasTranscript: boolean; threshold?: number }
  | { type: "transcript_activity"; now: number; hasTranscript: boolean }
  | { type: "tick"; now: number; hasTranscript: boolean }
  | { type: "typing_start" }
  | { type: "typing_end" }
  | { type: "cancel_countdown" }
  | { type: "speech_resumed"; at: number }
  | { type: "set_timeout"; seconds: number }
  | { type: "reset" };

export interface SilenceStep {
  state: SilenceState;
  shouldSend: boolean;
}

export function clampSilenceSeconds(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SILENCE_SECONDS;
  return Math.min(MAX_SILENCE_SECONDS, Math.max(MIN_SILENCE_SECONDS, Math.round(value)));
}

export function rmsLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    sum += sample * sample;
  }
  return Math.sqrt(sum / samples.length);
}

export function createSilenceState(seconds: number | null | undefined = DEFAULT_SILENCE_SECONDS): SilenceState {
  const timeoutMs = clampSilenceSeconds(seconds) * 1000;
  return {
    phase: "idle",
    timeoutMs,
    silenceStartedAt: null,
    remainingMs: timeoutMs,
    progress: 0,
    hasSpeech: false,
    typing: false,
    micActive: false,
  };
}

function advanceCountdown(state: SilenceState, now: number, hasTranscript: boolean): SilenceStep {
  if (!state.micActive || state.typing || state.phase === "sent") {
    return { state, shouldSend: false };
  }
  if (!hasTranscript) {
    return {
      state: {
        ...state,
        phase: "listening",
        silenceStartedAt: null,
        remainingMs: state.timeoutMs,
        progress: 0,
      },
      shouldSend: false,
    };
  }
  const startedAt = state.silenceStartedAt ?? now;
  const elapsedMs = Math.max(0, now - startedAt);
  if (elapsedMs >= state.timeoutMs) {
    return {
      state: {
        ...state,
        phase: "sent",
        silenceStartedAt: startedAt,
        remainingMs: 0,
        progress: 1,
      },
      shouldSend: true,
    };
  }
  return {
    state: {
      ...state,
      phase: "counting",
      silenceStartedAt: startedAt,
      remainingMs: state.timeoutMs - elapsedMs,
      progress: elapsedMs / state.timeoutMs,
    },
    shouldSend: false,
  };
}

export function stepSilence(state: SilenceState, event: SilenceEvent): SilenceStep {
  switch (event.type) {
    case "mic_start":
      return {
        state: {
          ...state,
          phase: "listening",
          silenceStartedAt: null,
          remainingMs: state.timeoutMs,
          progress: 0,
          hasSpeech: false,
          typing: false,
          micActive: true,
        },
        shouldSend: false,
      };

    case "mic_stop":
      return {
        state: {
          ...state,
          phase: "idle",
          silenceStartedAt: null,
          remainingMs: state.timeoutMs,
          progress: 0,
          hasSpeech: false,
          micActive: false,
        },
        shouldSend: false,
      };

    case "reset":
      return {
        state: {
          ...state,
          phase: state.micActive ? "listening" : "idle",
          silenceStartedAt: null,
          remainingMs: state.timeoutMs,
          progress: 0,
          hasSpeech: false,
          typing: false,
        },
        shouldSend: false,
      };

    case "typing_start":
      return {
        state: {
          ...state,
          typing: true,
          phase: state.micActive ? "listening" : "idle",
          silenceStartedAt: null,
          remainingMs: state.timeoutMs,
          progress: 0,
        },
        shouldSend: false,
      };

    case "typing_end":
      return {
        state: {
          ...state,
          typing: false,
        },
        shouldSend: false,
      };

    // The student spoke again after the countdown ended, so it runs again from their last word.
    case "speech_resumed":
      if (!state.micActive) return { state, shouldSend: false };
      return {
        state: {
          ...state,
          phase: "counting",
          silenceStartedAt: event.at,
          remainingMs: state.timeoutMs,
          progress: 0,
          hasSpeech: true,
        },
        shouldSend: false,
      };

    case "cancel_countdown":
      if (!state.micActive) return { state, shouldSend: false };
      return {
        state: {
          ...state,
          phase: "listening",
          silenceStartedAt: null,
          remainingMs: state.timeoutMs,
          progress: 0,
          // Wait for new speech before restarting the silence countdown.
          hasSpeech: false,
        },
        shouldSend: false,
      };

    case "set_timeout": {
      const timeoutMs = clampSilenceSeconds(event.seconds) * 1000;
      if (state.phase === "counting" && state.silenceStartedAt !== null) {
        const elapsedMs = Math.max(0, state.timeoutMs - state.remainingMs);
        const remainingMs = Math.max(0, timeoutMs - elapsedMs);
        return {
          state: {
            ...state,
            timeoutMs,
            remainingMs,
            progress: Math.min(1, elapsedMs / timeoutMs),
          },
          shouldSend: false,
        };
      }
      return {
        state: {
          ...state,
          timeoutMs,
          remainingMs: timeoutMs,
          progress: 0,
        },
        shouldSend: false,
      };
    }

    case "transcript_activity":
      if (!state.micActive || state.typing || state.phase === "sent") {
        return { state, shouldSend: false };
      }
      // Words for speech from before this silence began arrive late, and don't restart the countdown.
      if (state.phase === "counting" && state.silenceStartedAt !== null && event.now <= state.silenceStartedAt) {
        return { state, shouldSend: false };
      }
      return {
        state: {
          ...state,
          phase: "speaking",
          hasSpeech: state.hasSpeech || event.hasTranscript,
          silenceStartedAt: null,
          remainingMs: state.timeoutMs,
          progress: 0,
        },
        shouldSend: false,
      };

    case "audio_level": {
      if (!state.micActive || state.typing || state.phase === "sent") {
        return { state, shouldSend: false };
      }
      const threshold = event.threshold ?? DEFAULT_SPEECH_THRESHOLD;
      if (event.level >= threshold) {
        return {
          state: {
            ...state,
            phase: "speaking",
            hasSpeech: true,
            silenceStartedAt: null,
            remainingMs: state.timeoutMs,
            progress: 0,
          },
          shouldSend: false,
        };
      }
      if (!state.hasSpeech && state.phase !== "counting") {
        return { state, shouldSend: false };
      }
      return advanceCountdown(state, event.now, event.hasTranscript);
    }

    case "tick":
      if (state.phase !== "counting") return { state, shouldSend: false };
      return advanceCountdown(state, event.now, event.hasTranscript);
  }
}
