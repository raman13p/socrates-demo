"use client";

import { Theme } from "@/components/Sidebar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { transcribe } from "@/app/drill/actions";
import { finishInterview, openInterview, sendAnswer } from "../actions";
import { elapsed, recordingFile } from "../audio";
import {
  COUNTDOWN_SHOWN_AFTER_MS,
  DEFAULT_SPEECH_THRESHOLD,
  clampSilenceSeconds,
  createSilenceState,
  rmsLevel,
  stepSilence,
  type SilenceEvent,
  type SilenceState,
} from "../silence";
import {
  chooseTranscriptionMode,
  combineDraftAndInterim,
  getSpeechRecognitionCtor,
  insertWords,
  mergeTranscript,
  movePlace,
  resampleTo16k,
  type BrowserSpeechRecognition,
  type TranscriptionMode,
} from "./liveSpeech";
import { afterSettling, backupStep, browserStalled, clipDone, cutsWord, finalWordsCover, hasMoreThan, hearVoice, holdsSpeech, joinSound, leavesOut, mayHoldWords, moreWasSaid, newClip, splitAtQuiet, splitTail, wasSpoken, withoutRepeat, wordsAfter, wordsSpokenAt, type Clip } from "./clips";
import { playInterviewerVoice } from "./interviewerVoice";
import { boardStatus, loadBoard, type BoardLoad } from "@/whiteboard/load";
import { createEditorState, type WhiteboardEditorState } from "@/whiteboard/state";
import Whiteboard from "./Whiteboard";
import { loadWhiteboard, saveWhiteboard } from "./whiteboardActions";
import styles from "./room.module.css";

type Session = Awaited<ReturnType<typeof openInterview>>;
type RoomSettings = {
  theme: "system" | "light" | "dark";
  voice: boolean;
  speed: 0.9 | 1 | 1.1;
  silenceSeconds?: number;
};
type PanelTab = "transcript" | "case" | "notes" | "whiteboard";
type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

const MAX_ANSWER_CHARS = 5_000;
const submission = z.object({ text: z.string().max(MAX_ANSWER_CHARS), id: z.uuid() });
const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;
const editsSchema = z.record(z.string(), z.string());
// Where a recording's words go in the draft. Null, which means the end, until something is said.
type Place = { at: number | null };

interface UnsavedClip {
  blob: Blob;
  place: Place;
  heard: boolean;
  spoken: boolean;
  keptWords: string;
  takenWords: string;
  browserWords: string;
  moreSaid: boolean;
  cutShort: boolean;
}

interface Recording {
  clip: Clip;
  place: Place;
  // Words in this recording that the browser has already put in the draft.
  settledWords: string;
  // The ones the student has edited since, so they stay in the draft as they are.
  keptWords: string;
  // The ones taken out of the draft again, because the recording's transcript will have them.
  takenWords: string;
  // What the browser made of this recording, for when its transcript never comes.
  browserWords: string;
  // The words it had shown but not settled.
  interim: string;
  // It ended while the student was speaking, so its last sound goes in front of the next recording.
  cutShort: boolean;
  // It starts with the last sound of the one before, so it is needed even if nobody speaks in it.
  continues: boolean;
  finish: (needed?: Promise<boolean>) => Promise<void>;
  next: () => void;
  restart: () => void;
  discard: () => void;
}

// A browser that hasn't settled the last words this long after it was stopped isn't going to.
const LAST_WORDS_WAIT_MS = 1_500;
const POLL_MS = 100;
// The server takes 30 seconds at a time. A tab the browser has slowed down can record for longer.
const PART_SAMPLES = 28 * 16_000;

function dropRecognition(recognition: BrowserSpeechRecognition) {
  recognition.onresult = recognition.onerror = recognition.onend = null;
  try {
    recognition.abort();
  } catch {
    // It may already have stopped.
  }
}

/** Stops the browser's recognition and waits for its last result. False if it failed or never finished. */
async function endRecognition(recognition: BrowserSpeechRecognition) {
  let timer = 0;
  const ended = await new Promise<boolean>(resolve => {
    timer = window.setTimeout(() => resolve(false), LAST_WORDS_WAIT_MS);
    recognition.onend = () => resolve(true);
    recognition.onerror = event => {
      if (event.error !== "no-speech") resolve(false);
    };
    try {
      recognition.stop();
    } catch {
      resolve(false);
    }
  });
  window.clearTimeout(timer);
  dropRecognition(recognition);
  return ended;
}

const RING_RADIUS = 16;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function readSavedEdits(storageKey: string): Record<number, string> {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = editsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return {};
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(parsed.data)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0) out[idx] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function Timer({ started }: { started: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [started]);
  return <time className={styles.timerPill} aria-label="Elapsed time">{elapsed(seconds)}</time>;
}

function MicIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
      <path d="M8 21h8" />
      {!active && <path d="M4 4l16 16" />}
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-8 8H7l-4 3v-7a8 8 0 1 1 18-4Z" />
      <path d="M8 11h8" />
      <path d="M8 15h5" />
    </svg>
  );
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      {muted ? (
        <path d="m16 9 5 6m0-6-5 6" />
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
        </>
      )}
    </svg>
  );
}

function EndIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 15c2.2-2.2 5-3.2 8-3.2s5.8 1 8 3.2" />
      <path d="M6 17v-3" />
      <path d="M18 17v-3" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </svg>
  );
}

export default function Room({
  caseId,
  title,
  caseType,
  industry,
  userId,
  initialSettings,
}: {
  caseId: string;
  title: string;
  caseType: string;
  industry: string;
  userId: string;
  initialSettings: RoomSettings;
}) {
  const router = useRouter();
  const key = `interview-${userId}-${caseId}`;
  const [session, setSession] = useState<Session>();
  const [activeTab, setActiveTab] = useState<PanelTab>("transcript");
  const [draft, setDraft] = useState("");
  const [interim, setInterim] = useState("");
  const [notes, setNotes] = useState("");
  const [boardState, setBoardState] = useState<WhiteboardEditorState>(() => createEditorState());
  const [boardLoad, setBoardLoad] = useState<BoardLoad | null>(null);
  const [boardLoadAttempt, setBoardLoadAttempt] = useState(0);
  const [boardSaveStatus, setBoardSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [editedTurns, setEditedTurns] = useState<Record<number, string>>({});
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");

  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(false);
  const [clipFailed, setClipFailed] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const [micOn, setMicOn] = useState(false);
  const [mode, setMode] = useState<TranscriptionMode | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [composerOpen, setComposerOpen] = useState(true);
  const [voiceMuted, setVoiceMuted] = useState(!initialSettings.voice);
  const [interviewerSpeaking, setInterviewerSpeaking] = useState(false);
  const [replayCount, setReplayCount] = useState(0);
  const [audioError, setAudioError] = useState(false);

  const initialTimeout = clampSilenceSeconds(initialSettings.silenceSeconds);
  const [silenceSeconds, setSilenceSeconds] = useState(initialTimeout);
  const [silence, setSilence] = useState<SilenceState>(() => createSilenceState(initialTimeout));

  const logRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sendButtonRef = useRef<HTMLButtonElement>(null);

  const sessionRef = useRef<Session | undefined>(undefined);
  const draftRef = useRef("");
  const interimRef = useRef("");
  const busyRef = useRef(false);
  const silenceRef = useRef<SilenceState>(silence);
  const micActiveRef = useRef(false);
  const modeRef = useRef<TranscriptionMode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const recordingRef = useRef<Recording | null>(null);
  // Recordings whose words aren't in the draft yet, in the order they were spoken.
  const unsavedClipsRef = useRef<UnsavedClip[]>([]);
  // Of every recording whose words may still come.
  const placesRef = useRef(new Set<Place>());
  // Resolves when every recording that has ended is in the queue, because they can finish out of order.
  const clipTurnRef = useRef<Promise<void>>(Promise.resolve());
  const clipQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Settles when every recording stopped so far has been handled.
  const outstandingRef = useRef<Promise<unknown>>(Promise.resolve());
  const lastVoiceAtRef = useRef(0);
  const liveWordsAtRef = useRef(0);
  // For the browser's own recognition: whether it has returned words since the microphone opened, and how often it settled some.
  const browserHeardRef = useRef(false);
  const settledRef = useRef(0);
  const lastResultAtRef = useRef(0);
  // Counts microphone stops, so a request still waiting for permission knows it is no longer wanted.
  const micStopsRef = useRef(0);
  const closingRecordingRef = useRef<Recording | null>(null);
  const pendingClipsRef = useRef(0);
  // Recordings with speech that have ended, but whose words aren't in the draft yet.
  const closingClipsRef = useRef(0);
  // A failed recording waits for the student, so it isn't paid for again without asking.
  const clipsHeldRef = useRef(false);
  // The end of the last transcribed recording, when it may be half a word.
  const tailRef = useRef<{ sound: Float32Array; said: string } | null>(null);
  // An interview the student has ended or left for good.
  const leftSessionRef = useRef<string | null>(null);
  const closedRef = useRef(false);
  const mockClipUsedRef = useRef(false);
  // Set after the browser's own speech recognition fails, so it isn't tried again on every answer.
  const browserSpeechFailedRef = useRef(false);
  const heardRef = useRef("");
  const playingRef = useRef("");
  // True from when the student turns the microphone on until they turn it off, so it opens again after each reply.
  const handsFreeRef = useRef(false);
  const startMicRef = useRef<() => void>(() => {});
  const autoSendRef = useRef<() => void>(() => {});
  const boardLoadedRef = useRef<string | null>(null);
  const lastSavedBoardRef = useRef<string>("");
  const boardSaveTimerRef = useRef<number | null>(null);
  const boardLatestRef = useRef<WhiteboardEditorState["board"]>(boardState.board);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    boardLatestRef.current = boardState.board;
  }, [boardState.board]);

  const persistBoard = useCallback(async (id: string, board: WhiteboardEditorState["board"]) => {
    const serialized = JSON.stringify(board);
    setBoardSaveStatus("saving");
    try {
      await saveWhiteboard(id, board);
      lastSavedBoardRef.current = serialized;
      setBoardSaveStatus("saved");
      return true;
    } catch {
      setBoardSaveStatus("error");
      return false;
    }
  }, []);

  useEffect(() => {
    const id = session?.sessionId;
    if (!id || boardLoadedRef.current === id) return;
    let active = true;
    void loadBoard(id, loadWhiteboard).then(result => {
      if (!active) return;
      if (result.board) {
        boardLoadedRef.current = id;
        lastSavedBoardRef.current = JSON.stringify(result.board);
        setBoardState(createEditorState(result.board));
        setBoardSaveStatus(result.board.nodes.length > 0 ? "saved" : "idle");
      }
      setBoardLoad(result);
    });
    return () => {
      active = false;
    };
  }, [boardLoadAttempt, session?.sessionId]);

  useEffect(() => {
    const id = session?.sessionId;
    if (!id || boardLoadedRef.current !== id) return;
    const serialized = JSON.stringify(boardState.board);
    if (serialized === lastSavedBoardRef.current) return;
    if (boardSaveTimerRef.current !== null) window.clearTimeout(boardSaveTimerRef.current);
    boardSaveTimerRef.current = window.setTimeout(() => {
      boardSaveTimerRef.current = null;
      void persistBoard(id, boardState.board);
    }, 400);
    return () => {
      if (boardSaveTimerRef.current !== null) {
        window.clearTimeout(boardSaveTimerRef.current);
        boardSaveTimerRef.current = null;
      }
    };
  }, [boardState.board, persistBoard, session?.sessionId]);

  useEffect(() => {
    function flushOnHide() {
      if (document.visibilityState !== "hidden") return;
      const id = sessionRef.current?.sessionId;
      if (!id || boardLoadedRef.current !== id) return;
      const latest = boardLatestRef.current;
      if (JSON.stringify(latest) !== lastSavedBoardRef.current) {
        void persistBoard(id, latest);
      }
    }
    document.addEventListener("visibilitychange", flushOnHide);
    return () => document.removeEventListener("visibilitychange", flushOnHide);
  }, [persistBoard]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    interimRef.current = interim;
  }, [interim]);

  useEffect(() => {
    busyRef.current = Boolean(busy || session?.pending);
  }, [busy, session?.pending]);

  const dispatchSilence = useCallback((event: SilenceEvent) => {
    const result = stepSilence(silenceRef.current, event);
    silenceRef.current = result.state;
    setSilence(result.state);
    return result;
  }, []);

  // Keep silence timeout in sync if changed in Settings in another tab.
  useEffect(() => {
    function syncFromStorage() {
      const stored = localStorage.getItem(`socrates.${userId}.silenceSeconds`);
      if (!stored) return;
      const next = clampSilenceSeconds(Number(stored));
      setSilenceSeconds(next);
      dispatchSilence({ type: "set_timeout", seconds: next });
    }
    window.addEventListener("storage", syncFromStorage);
    return () => window.removeEventListener("storage", syncFromStorage);
  }, [dispatchSilence, userId]);

  const writeDraft = useCallback(
    (text: string) => {
      const before = draftRef.current;
      draftRef.current = text;
      setDraft(text);
      // Words can still arrive after the interview was left, and the next one must not start with them.
      if (sessionRef.current?.sessionId === leftSessionRef.current) return;
      // The page may have been opened again since this one closed, and the draft there is newer.
      if (closedRef.current && (sessionStorage.getItem(`${key}-draft`) ?? "") !== before) return;
      sessionStorage.setItem(`${key}-draft`, text);
    },
    [key],
  );

  const editDraft = useCallback(
    (text: string) => {
      for (const place of placesRef.current) {
        if (place.at !== null) place.at = movePlace(place.at, draftRef.current, text);
      }
      writeDraft(text);
    },
    [writeDraft],
  );

  /** Adds spoken words where they were said, so text typed since then stays behind them. */
  const addWords = useCallback(
    (words: string, place?: Place) => {
      const before = draftRef.current;
      const at = place?.at ?? before.length;
      const { text, end } = insertWords(before, at, words);
      for (const other of placesRef.current) {
        if (other !== place && other.at !== null && other.at >= at) other.at += text.length - before.length;
      }
      if (place) place.at = end;
      writeDraft(text);
    },
    [writeDraft],
  );

  const editNotes = useCallback(
    (text: string) => {
      setNotes(text);
      const id = sessionRef.current?.sessionId;
      if (id) sessionStorage.setItem(`${key}-notes-${id}`, text);
    },
    [key],
  );

  const showInterim = useCallback((text: string) => {
    interimRef.current = text;
    setInterim(text);
  }, []);

  /** The recording is about to be transcribed, so the words the browser took from it must not count twice. */
  const takeBackWords = useCallback((recording: Recording, interim: string) => {
    const words = recording.settledWords;
    const inDraft = Boolean(words) && draftRef.current.endsWith(words);
    if (inDraft) {
      editDraft(draftRef.current.slice(0, -words.length).trimEnd());
      recording.place.at = draftRef.current.length;
      recording.takenWords = words;
    }
    // The student has edited them, so their version stays.
    else recording.keptWords = words;
    recording.interim = interim;
    recording.browserWords = mergeTranscript(inDraft ? words : "", interim);
  }, [editDraft]);

  /** Turns the microphone off. The last words go in the draft only if they are kept. */
  const stopMic = useCallback((keepWords = false) => {
    micStopsRef.current++;
    const betweenSessions = modeRef.current === "web-speech" && !recognitionRef.current;
    micActiveRef.current = false;
    setMicOn(false);
    setMicLevel(0);
    setMode(null);
    modeRef.current = null;

    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const recording = recordingRef.current;
    recordingRef.current = null;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (keepWords) {
      closingRecordingRef.current = recording;
      if (recording) recording.place.at ??= draftRef.current.length;
      const settled = settledRef.current;
      const resultAt = lastResultAtRef.current;
      const stalled = Boolean(recording && browserStalled(recording.clip, resultAt));
      const shownWords = interimRef.current;
      const allShown = mergeTranscript(recording?.settledWords ?? "", shownWords);
      const shown = countWords(recording?.settledWords ?? "") + countWords(interimRef.current);
      let needed = recognition
        ? endRecognition(recognition).then(ended => {
            const words = interimRef.current;
            closingRecordingRef.current = null;
            showInterim("");
            // The browser can settle fewer words than it had shown.
            const dropped = Boolean(recording && !words && leavesOut(recording.settledWords, allShown, true));
            const enough = !recording || !dropped && (!stalled ||
              finalWordsCover(recording.clip, resultAt, countWords(recording.settledWords) - shown));
            if (settledRef.current > settled && !words && enough) return false;
            // The recording is the better copy of words the browser never finished, if it caught them.
            if (!recording?.clip.lastVoiceAt) {
              if (words) addWords(words, recording?.place);
              return false;
            }
            if (ended && !words && !dropped && !mayHoldWords(recording.clip)) return false;
            takeBackWords(recording, dropped ? shownWords : words);
            // The shorter words it settled are among the ones it had shown.
            if (dropped && !recording.keptWords) recording.browserWords = allShown;
            return true;
          })
        : undefined;
      // The browser's recognition is starting again, so nothing more comes from it.
      if (betweenSessions && recording) {
        if (mayHoldWords(recording.clip)) takeBackWords(recording, interimRef.current);
        else needed = Promise.resolve(false);
      }
      const saved = recording ? recording.finish(needed) : needed;
      outstandingRef.current = Promise.all([outstandingRef.current, saved]);
    } else {
      if (recognition) dropRecognition(recognition);
      recording?.discard();
      showInterim("");
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    dispatchSilence({ type: "mic_stop" });
  }, [addWords, dispatchSilence, showInterim, takeBackWords]);

  const submit = useCallback(
    async (id: string, answer: z.infer<typeof submission>) => {
      stopMic();
      sessionStorage.setItem(`${key}-sent`, JSON.stringify(answer));
      setBusy("Thinking…");
      setMessage("");
      try {
        const next = await sendAnswer(id, answer.text, answer.id);
        if ("limit" in next) {
          setRetry(true);
          setMessage(next.limit);
          return;
        }
        setSession(next);
        editDraft("");
        sessionStorage.removeItem(`${key}-sent`);
        setRetry(false);
        dispatchSilence({ type: "reset" });
      } catch {
        setRetry(true);
        setMessage("Could not confirm delivery. Retry the same answer.");
      } finally {
        setBusy("");
      }
    },
    [dispatchSilence, editDraft, key, stopMic],
  );

  // Open or resume the interview session.
  useEffect(() => {
    if (session && !session.pending) return;
    let active = true;
    async function resume() {
      const current = await openInterview(caseId, sessionStorage.getItem(key));
      if (!active) return;
      sessionStorage.setItem(key, current.sessionId);
      setSession(current);
      const savedDraft = sessionStorage.getItem(`${key}-draft`) ?? "";
      draftRef.current = savedDraft;
      setDraft(savedDraft);
      setNotes(sessionStorage.getItem(`${key}-notes-${current.sessionId}`) ?? "");
      setEditedTurns(readSavedEdits(`${key}-edits-${current.sessionId}`));
      const sent = sessionStorage.getItem(`${key}-sent`);
      if (current.savedAnswer) {
        sessionStorage.setItem(`${key}-sent`, JSON.stringify(current.savedAnswer));
        setRetry(true);
        setMessage("Your last answer is saved. Press Retry send to continue.");
        return;
      }
      if (current.pending) return;
      if (sent) await submit(current.sessionId, submission.parse(JSON.parse(sent)));
    }
    const timer = window.setTimeout(
      () => {
        resume().catch(() => {
          if (active) setMessage("Unable to resume. Refresh to retry.");
        });
      },
      session?.pending ? 1500 : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [caseId, key, session, submit]);

  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      stopMic();
    };
  }, [stopMic]);

  useEffect(() => {
    if (logRef.current && activeTab === "transcript") {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [session, busy, interim, activeTab]);

  useEffect(() => {
    if (session?.done) localStorage.setItem(`socrates.${userId}.completed`, "yes");
  }, [session?.done, userId]);

  const lastInterviewerLine = session?.lines.findLast(line => !line.candidate)?.text ?? "";
  const interviewerTurnCount = session?.lines.filter(line => !line.candidate).length ?? 0;
  const done = Boolean(session?.done);
  const waiting = Boolean(busy) || Boolean(session?.pending);

  // Play the latest interviewer line once, animate the orb while it plays, then listen again if the student is speaking.
  useEffect(() => {
    if (!session || micOn || done || waiting || !lastInterviewerLine) return;
    const line = `${interviewerTurnCount}:${replayCount}`;
    // Muted halfway through a line: the student has heard enough of it, and can answer.
    const cutShort = voiceMuted && playingRef.current === line;
    if (heardRef.current === line && !cutShort) return;
    let active = true;
    const stop = new AbortController();
    const onStart = () => {
      if (!active) return;
      heardRef.current = playingRef.current = line;
      setAudioError(false);
      setInterviewerSpeaking(true);
    };
    const finished = (failed = false) => {
      if (!active) return;
      heardRef.current = line;
      playingRef.current = "";
      setInterviewerSpeaking(false);
      if (failed) setAudioError(true);
      if (handsFreeRef.current) startMicRef.current();
    };

    if (voiceMuted || (session.browserVoice && !("speechSynthesis" in window))) {
      // Nothing to hear, so the student can answer straight away.
      const timer = window.setTimeout(finished, 0);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    if (session.browserVoice) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(lastInterviewerLine);
      utterance.rate = initialSettings.speed;
      utterance.onstart = onStart;
      utterance.onend = () => finished();
      utterance.onerror = () => finished();
      window.speechSynthesis.speak(utterance);
    } else {
      void playInterviewerVoice(session.sessionId, initialSettings.speed, stop.signal, onStart).then(result => {
        if (active && typeof result === "object") setMessage(result.limit);
        finished(result !== "played");
      });
    }

    return () => {
      active = false;
      setInterviewerSpeaking(false);
      if (session.browserVoice) window.speechSynthesis.cancel();
      stop.abort();
    };
  }, [session, interviewerTurnCount, lastInterviewerLine, replayCount, voiceMuted, micOn, done, waiting, initialSettings.speed]);

  // Returns what went wrong if the words in the recording are still missing.
  const transcribeClip = useCallback(
    async ({ blob, place, heard, spoken, keptWords, takenWords, browserWords, moreSaid, cutShort }: UnsavedClip, sessionId: string) => {
      try {
        const AudioCtor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
        if (!AudioCtor) throw new Error("Audio decoding unavailable");
        const decodeCtx = new AudioCtor();
        try {
          const decoded = await decodeCtx.decodeAudioData(await blob.arrayBuffer());
          const sound = joinSound(tailRef.current?.sound ?? null, resampleTo16k(decoded.getChannelData(0), decoded.sampleRate));
          const { head, tail } = cutShort ? splitTail(sound) : { head: sound, tail: null };
          // One that is compared with the browser's words has to keep all of its own, so its end is transcribed twice.
          const mono16k = browserWords ? sound : head;
          if (mono16k.length < 160) {
            if (heard && !browserWords) return "Part of your answer wasn't recorded. Leave it out and type what's missing.";
            addWords(browserWords, place);
            tailRef.current = null;
            return;
          }
          const result = { text: "", mock: false };
          for (const samples of splitAtQuiet(mono16k, PART_SAMPLES)) {
            if (leftSessionRef.current === sessionId) return;
            if (samples.length < 160) break;
            const part = await transcribe(sessionId, recordingFile(samples));
            if ("error" in part) return part.error;
            if (!part.text && holdsSpeech(samples, DEFAULT_SPEECH_THRESHOLD)) {
              return "No words were found in part of your answer. Retry it, or leave it out.";
            }
            result.text = `${result.text} ${part.text}`.trim();
            result.mock ||= Boolean(part.mock);
          }
          if (leftSessionRef.current === sessionId) return;
          if (!result.text && spoken) return "No words were found in part of your answer. Retry it, or leave it out.";
          const settled = keptWords || takenWords;
          if (!result.mock && ((settled && moreSaid && !hasMoreThan(result.text, settled)) || leavesOut(result.text, browserWords))) {
            return "Part of your answer wasn't transcribed. Retry it, or leave it out.";
          }
          const said = result.text;
          if (tailRef.current?.said) result.text = withoutRepeat(tailRef.current.said, result.text);
          tailRef.current = tail && { sound: tail, said: browserWords ? said : "" };
          if (result.mock) mockClipUsedRef.current = true;
          addWords((keptWords ? wordsAfter(result.text, keptWords).words : result.text) || browserWords, place);
          setMessage(result.mock ? "Mock transcript added. Edit anytime or wait for silence auto-send." : "");
        } finally {
          void decodeCtx.close().catch(() => {});
        }
      } catch {
        return "Some of your answer couldn't be transcribed. Retry it, or leave it out and type what's missing.";
      }
    },
    [addWords],
  );

  // One recording at a time, in the order they were spoken. Later ones wait behind one that failed, so words never swap places.
  const saveClips = useCallback(
    (sessionId: string) => {
      async function run() {
        setTranscribing(true);
        let problem: string | undefined;
        while (unsavedClipsRef.current.length && !clipsHeldRef.current) {
          const unsaved = unsavedClipsRef.current[0];
          problem = await transcribeClip(unsaved, sessionId);
          if (problem) {
            clipsHeldRef.current = true;
          } else {
            unsavedClipsRef.current.shift();
            placesRef.current.delete(unsaved.place);
          }
        }
        setClipFailed(clipsHeldRef.current);
        if (problem) setMessage(problem);
        pendingClipsRef.current--;
        if (!pendingClipsRef.current) setTranscribing(false);
      }
      pendingClipsRef.current++;
      clipQueueRef.current = clipQueueRef.current.then(run);
      outstandingRef.current = Promise.all([outstandingRef.current, clipQueueRef.current]);
      return clipQueueRef.current;
    },
    [transcribeClip],
  );

  const startRecording = useCallback(
    (stream: MediaStream, sessionId: string) => {
      function record() {
        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream);
          recorder.start();
        } catch {
          setMessage("Audio recording unavailable in this browser. Type your answer instead.");
          stopMic();
          return;
        }
        const clip = newClip(Date.now());
        const chunks: Blob[] = [];
        recorder.ondataavailable = event => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        const place: Place = { at: null };
        placesRef.current.add(place);
        const recording: Recording = {
          clip,
          place,
          settledWords: "",
          keptWords: "",
          takenWords: "",
          browserWords: "",
          interim: "",
          cutShort: false,
          continues: false,
          // Resolves once the words are in the draft, or known to be missing from it.
          finish: needed => new Promise<void>(resolve => {
            const spoken = recording.clip.lastVoiceAt !== null;
            if (spoken) closingClipsRef.current++;
            const turn = clipTurnRef.current;
            let endTurn = () => {};
            clipTurnRef.current = new Promise(next => { endTurn = next; });
            const done = () => {
              if (spoken) closingClipsRef.current--;
              resolve();
            };
            const save = async () => {
              const wanted = recording.continues || recording.clip.lastVoiceAt !== null ||
                (!mockClipUsedRef.current && sessionRef.current?.standInTranscript);
              // Speech without sound data is missing words, so it goes through to be reported.
              const kept = await needed !== false && wanted && (chunks.length > 0 || mayHoldWords(recording.clip));
              await turn;
              if (!kept) {
                endTurn();
                placesRef.current.delete(place);
                return done();
              }
              const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
              unsavedClipsRef.current.push({
                blob,
                place,
                heard: mayHoldWords(recording.clip),
                spoken: wasSpoken(recording.clip),
                keptWords: recording.keptWords,
                takenWords: recording.takenWords,
                browserWords: recording.browserWords,
                cutShort: recording.cutShort,
                moreSaid: moreWasSaid(recording.clip, recording.interim),
              });
              endTurn();
              void saveClips(sessionId).then(done);
            };
            // It stops by itself when the microphone is unplugged.
            if (recorder.state === "inactive") return void save();
            recorder.onstop = () => void save();
            recorder.stop();
          }),
          next: () => {
            // The new recording starts before this one ends, so nothing is lost in between.
            recording.cutShort = cutsWord(recording.clip, Date.now());
            record();
            if (recording.cutShort && recordingRef.current !== recording && recordingRef.current) recordingRef.current.continues = true;
            outstandingRef.current = Promise.all([outstandingRef.current, recording.finish()]);
          },
          restart: () => {
            record();
            recording.discard();
          },
          discard: () => {
            placesRef.current.delete(place);
            if (recorder.state !== "inactive") recorder.stop();
          },
        };
        recordingRef.current = recording;
      }

      record();
    },
    [saveClips, stopMic],
  );

  const switchToRecordings = useCallback(
    (stream: MediaStream, sessionId: string) => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) dropRecognition(recognition);
      modeRef.current = "chunked-server";
      setMode("chunked-server");
      const recording = recordingRef.current;
      if (recording?.clip.lastVoiceAt) {
        // The recording holds the words the browser hasn't settled, so it carries on.
        takeBackWords(recording, interimRef.current);
      } else if (interimRef.current) {
        // Too quiet for the recording to be used, so the browser's words are all there is.
        addWords(interimRef.current, recording?.place);
        recording?.restart();
      }
      showInterim("");
      if (!recordingRef.current) startRecording(stream, sessionId);
    },
    [addWords, showInterim, startRecording, takeBackWords],
  );

  const startWebSpeech = useCallback(
    (stream: MediaStream, sessionId: string) => {
      const Ctor = getSpeechRecognitionCtor(window);
      if (!Ctor) {
        switchToRecordings(stream, sessionId);
        return;
      }
      modeRef.current = "web-speech";
      setMode("web-speech");
      startRecording(stream, sessionId);

      function attach() {
        if (!micActiveRef.current || modeRef.current !== "web-speech" || !Ctor) return;
        const recognition = new Ctor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = navigator.language || "en-US";
        recognitionRef.current = recognition;

        recognition.onresult = event => {
          browserHeardRef.current = true;
          const now = lastResultAtRef.current = Date.now();
          let finalized = "";
          let liveInterim = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = res?.[0]?.transcript ?? "";
            if (!transcript) continue;
            if (res?.isFinal) finalized = mergeTranscript(finalized, transcript);
            else liveInterim = mergeTranscript(liveInterim, transcript);
          }
          if ((finalized || liveInterim) && recordingRef.current) recordingRef.current.clip.sinceResultMs = 0;
          if (finalized) {
            const recording = recordingRef.current ?? closingRecordingRef.current;
            addWords(finalized, recording?.place);
            settledRef.current++;
            if (recordingRef.current?.clip.lastVoiceAt && leavesOut(mergeTranscript(finalized, liveInterim), interimRef.current, true)) {
              // It settled fewer words than it had shown, so the recording decides what was said.
              const current = recordingRef.current;
              const allShown = mergeTranscript(current.settledWords, interimRef.current);
              current.settledWords = mergeTranscript(current.settledWords, finalized);
              switchToRecordings(stream, sessionId);
              if (!current.keptWords) current.browserWords = allShown;
              return;
            }
            const rest = recordingRef.current && afterSettling(recordingRef.current.clip, now, countWords(finalized));
            if (recording && (liveInterim || rest || !recordingRef.current)) {
              // It also holds the start of the next phrase, so it can't start again yet.
              if (rest) recording.clip = rest;
              recording.settledWords = mergeTranscript(recording.settledWords, finalized);
            } else {
              recording?.restart();
            }
          }
          showInterim(liveInterim);

          const hasText = combineDraftAndInterim(draftRef.current, liveInterim).trim().length > 0;
          if (hasText && micActiveRef.current) {
            const spokenAt = wordsSpokenAt(now, Boolean(liveInterim), lastVoiceAtRef.current, liveWordsAtRef.current);
            if (liveInterim) liveWordsAtRef.current = spokenAt;
            dispatchSilence({ type: "transcript_activity", now: spokenAt, hasTranscript: true });
          }
        };

        recognition.onerror = event => {
          if (!micActiveRef.current) return;
          if (event.error === "no-speech") return;
          browserSpeechFailedRef.current = true;
          switchToRecordings(stream, sessionId);
        };

        recognition.onend = () => {
          if (!micActiveRef.current || modeRef.current !== "web-speech") return;
          recognitionRef.current = null;
          if (interimRef.current && recordingRef.current?.clip.lastVoiceAt) {
            // It never finished these words, and the recording has them.
            switchToRecordings(stream, sessionId);
            return;
          }
          if (interimRef.current) {
            // The next session starts from nothing, so these words are as settled as they will get.
            addWords(interimRef.current, recordingRef.current?.place);
            showInterim("");
            recordingRef.current?.restart();
          }
          restartTimerRef.current = window.setTimeout(() => {
            if (micActiveRef.current && modeRef.current === "web-speech") attach();
          }, 250);
        };

        try {
          recognition.start();
        } catch {
          switchToRecordings(stream, sessionId);
        }
      }

      attach();
    },
    [addWords, dispatchSilence, showInterim, startRecording, switchToRecordings],
  );

  // Turns the microphone off and puts every word said so far in the draft. False if some are still missing.
  async function collectWords() {
    if (micActiveRef.current) stopMic(true);
    await outstandingRef.current;
    return !unsavedClipsRef.current.length;
  }

  function toggleMic() {
    if (!micOn) {
      handsFreeRef.current = true;
      return startMic();
    }
    handsFreeRef.current = false;
    void collectWords();
  }

  async function sendDraft() {
    if (!session) return;
    setBusy("Finishing your transcript…");
    const complete = await collectWords();
    const text = draftRef.current.trim();
    if (complete && text.length > MAX_ANSWER_CHARS) {
      setBusy("");
      setMessage(`Your answer is ${text.length - MAX_ANSWER_CHARS} characters too long. Shorten it, then send.`);
      return;
    }
    if (complete && text) return submit(session.sessionId, { id: crypto.randomUUID(), text });
    setBusy("");
    if (complete) setMessage("No words were found. Speak again or type your answer.");
    else setMessage("Part of your answer isn't transcribed yet. Retry it, or leave it out, then send.");
  }

  async function retryClips(leaveOutFirst: boolean) {
    if (!session) return;
    clipsHeldRef.current = false;
    if (leaveOutFirst) {
      const left = unsavedClipsRef.current.shift();
      // Words that were already in the answer go back. The browser's guess at the rest is left out.
      if (left) {
        addWords(left.takenWords, left.place);
        tailRef.current = null;
        placesRef.current.delete(left.place);
      }
    }
    setClipFailed(false);
    setMessage("");
    await saveClips(session.sessionId);
  }

  async function startMic() {
    if (!session || done || waiting || retry || micActiveRef.current) return;
    setMessage("");
    setComposerOpen(true);
    setBusy("Opening microphone…");
    const stops = micStopsRef.current;
    let stream: MediaStream | undefined;
    try {
      // Words from just before the microphone was turned off come first.
      await outstandingRef.current;
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone unsupported");
      }
      if (micStopsRef.current !== stops) return;
      if (unsavedClipsRef.current.length) {
        // New words would go in ahead of the missing ones.
        setMessage("Retry the part of your answer that isn't transcribed yet, or leave it out, before you go on speaking.");
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // The student left the page while the browser was asking for permission.
      if (micStopsRef.current !== stops) return stream.getTracks().forEach(track => track.stop());
      const AudioCtor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (!AudioCtor) throw new Error("Web Audio unsupported");
      const audioCtx = new AudioCtor();
      if (audioCtx.state === "suspended") {
        // Don't block mic startup if the browser delays resuming audio output.
        void audioCtx.resume().catch(() => {});
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      micActiveRef.current = true;
      mockClipUsedRef.current = false;
      tailRef.current = null;
      browserHeardRef.current = false;
      lastVoiceAtRef.current = liveWordsAtRef.current = 0;
      setMicOn(true);
      dispatchSilence({ type: "mic_start" });

      const samples = new Float32Array(analyser.fftSize);
      const openStream = stream;
      const openSession = session.sessionId;
      pollTimerRef.current = window.setInterval(() => {
        if (!micActiveRef.current || !analyserRef.current) return;
        analyserRef.current.getFloatTimeDomainData(samples);
        const level = rmsLevel(samples);
        setMicLevel(Math.min(1, level * 5.5));
        const recording = recordingRef.current;
        if (recording) {
          const now = Date.now();
          const { clip } = recording;
          if (level >= DEFAULT_SPEECH_THRESHOLD) {
            lastVoiceAtRef.current = now;
            hearVoice(clip, now, POLL_MS);
            recording.place.at ??= draftRef.current.length;
          }
          if (modeRef.current === "chunked-server") {
            if (clipDone(clip, now)) recording.next();
          } else {
            const hasInterim = Boolean(interimRef.current);
            const step = backupStep(clip, now, { heard: browserHeardRef.current, hasInterim });
            if (step === "restart") recording.restart();
            if (step === "take-over") {
              // Talking for long without a break, or a cough, isn't a sign of a broken browser.
              if (!hasInterim && (!browserHeardRef.current || wasSpoken(clip))) browserSpeechFailedRef.current = true;
              switchToRecordings(openStream, openSession);
            }
          }
        }
        // Words still being transcribed count, so the countdown starts when the student stops, not when the text arrives.
        const hasTranscript = Boolean(recordingRef.current?.clip.lastVoiceAt) || closingClipsRef.current > 0 ||
          combineDraftAndInterim(draftRef.current, interimRef.current).trim().length > 0;
        const step = dispatchSilence({
          type: "audio_level",
          level,
          now: Date.now(),
          hasTranscript,
        });
        if (step.shouldSend) {
          autoSendRef.current();
        }
      }, POLL_MS);

      const forceFallback = new URLSearchParams(window.location.search).get("speech") === "fallback";
      const chosen = chooseTranscriptionMode({
        hasSpeechRecognition: Boolean(getSpeechRecognitionCtor(window)),
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
        forceFallback: forceFallback || browserSpeechFailedRef.current,
      });

      if (chosen === "web-speech") {
        startWebSpeech(stream, session.sessionId);
      } else {
        switchToRecordings(stream, session.sessionId);
      }
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      handsFreeRef.current = false;
      setMessage("Microphone unavailable. Check browser permissions or type your answer.");
    } finally {
      setBusy("");
    }
  }

  async function autoSend() {
    if (!session || busyRef.current) return;
    const askedAt = Date.now();
    await outstandingRef.current;
    // A student who has started editing sends it themselves.
    if (sessionRef.current !== session || busyRef.current || !micActiveRef.current || silenceRef.current.typing) return;
    if (lastVoiceAtRef.current > askedAt) {
      dispatchSilence({ type: "speech_resumed", at: lastVoiceAtRef.current });
    } else if (unsavedClipsRef.current.length || !combineDraftAndInterim(draftRef.current, interimRef.current).trim()) {
      dispatchSilence({ type: "reset" });
    } else {
      await sendDraft();
    }
  }

  useEffect(() => {
    startMicRef.current = () => void startMic();
    autoSendRef.current = () => void autoSend();
  });

  function forgetSession() {
    stopMic();
    const currentId = sessionRef.current?.sessionId;
    leftSessionRef.current = currentId ?? null;
    for (const suffix of ["", "-draft", "-sent"]) sessionStorage.removeItem(key + suffix);
    if (currentId) {
      sessionStorage.removeItem(`${key}-notes-${currentId}`);
      sessionStorage.removeItem(`${key}-edits-${currentId}`);
    }
  }

  /** Saves whiteboard changes that autosave hasn't reached yet. False if they couldn't be saved. */
  async function saveBoard(id: string) {
    const latest = boardLatestRef.current;
    if (boardLoadedRef.current !== id || JSON.stringify(latest) === lastSavedBoardRef.current) return true;
    return persistBoard(id, latest);
  }

  // The report compares the whiteboard, so it has to be saved first.
  async function openReport(id: string) {
    if (!await saveBoard(id)) {
      setMessage("Could not save your whiteboard. Check your connection and open the report again.");
      return;
    }
    forgetSession();
    router.push(`/interviews/${caseId}/report/${id}`);
  }

  async function finish() {
    const currentId = sessionRef.current?.sessionId;
    if (!currentId || busyRef.current) return;
    handsFreeRef.current = false;
    stopMic();
    setBusy("Ending the interview…");
    setMessage("");
    try {
      if (!await saveBoard(currentId)) {
        setMessage("Could not save your whiteboard. Check your connection and press End again.");
        return;
      }
      setSession(await finishInterview(currentId));
      setRetry(false);
      forgetSession();
    } catch {
      setMessage("Could not end the interview. Check your connection and press End again.");
    } finally {
      setBusy("");
    }
  }

  function startEditTurn(index: number, currentText: string) {
    setEditingIndex(index);
    setEditingValue(currentText);
  }

  function saveEditedTurn(index: number) {
    const trimmed = editingValue.trim();
    if (!trimmed) return;
    const next = { ...editedTurns, [index]: trimmed };
    setEditedTurns(next);
    const id = sessionRef.current?.sessionId;
    if (id) sessionStorage.setItem(`${key}-edits-${id}`, JSON.stringify(next));
    setEditingIndex(null);
    setEditingValue("");
  }

  function loadEditedTurnToComposer(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setEditingIndex(null);
    setEditingValue("");
    setComposerOpen(true);
    editDraft(trimmed);
    dispatchSilence({ type: "typing_start" });
    setMessage("Loaded into composer. Edit and send as your next turn.");
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }

  function appendNoteHeading(heading: string) {
    const prefix = notes.trim() ? `${notes.trimEnd()}\n\n${heading}\n- ` : `${heading}\n- `;
    editNotes(prefix);
  }

  if (!session) {
    return (
      <main className={styles.room}>
        <Theme userId={userId} initialTheme={initialSettings.theme} />
        <div className={styles.loading}>
          <p role="status">{message || "Opening interview room…"}</p>
          {message && (
            <button
              onClick={() => {
                forgetSession();
                location.reload();
              }}
            >
              Start fresh
            </button>
          )}
        </div>
      </main>
    );
  }

  const promptText = session.lines[0]?.text ?? "";
  const combinedSendable = combineDraftAndInterim(draft, interim).trim();
  const countdownRemaining = Math.max(1, Math.ceil(silence.remainingMs / 1000));
  const counting = silence.phase === "counting" && silence.timeoutMs - silence.remainingMs >= COUNTDOWN_SHOWN_AFTER_MS;
  const ringOffset = RING_CIRCUMFERENCE * (1 - silence.progress);

  const orbClass = interviewerSpeaking
    ? styles.orbSpeaking
    : waiting
      ? styles.orbThinking
      : micOn
        ? styles.orbListening
        : "";

  const orbStatusText = done
    ? "Interview ended"
    : waiting
      ? busy || "Thinking…"
      : interviewerSpeaking
        ? "Interviewer is speaking…"
        : counting
          ? `Pause detected · sending in ${countdownRemaining}s`
          : micOn
            ? "Listening to your answer…"
            : "Ready when you are";

  const liveBadgeText = done
    ? "Ended"
    : micOn
      ? "Mic live"
      : interviewerSpeaking
        ? "Speaking"
        : session.mock
          ? "Mock room"
          : "Live";

  const meterHeights = [0.45, 0.85, 1, 0.72, 0.4].map(weight =>
    micOn ? Math.max(4, Math.round(4 + micLevel * 16 * weight)) : 4,
  );

  const whiteboardStatus = boardStatus(session?.sessionId, boardLoad);

  return (
    <main className={styles.room}>
      <Theme userId={userId} initialTheme={initialSettings.theme} />

      <header className={styles.topbar}>
        <div className={styles.titleGroup}>
          <Link href="/interviews" className={styles.backLink} aria-label="Back to interviews">
            <BackIcon />
          </Link>
          <div className={styles.titleText}>
            <h1>{title}</h1>
            <div className={styles.subtitle}>
              <span>{caseType}</span>
              <span aria-hidden="true">·</span>
              <span>{industry}</span>
              <span className={styles.stageTag}>{done ? "Ended" : session.stage}</span>
            </div>
          </div>
        </div>

        <div className={styles.topActions}>
          <span className={styles.statusPill}>
            <span
              className={`${styles.liveDot} ${micOn ? styles.liveDotActive : interviewerSpeaking ? styles.liveDotSpeaking : ""}`}
              aria-hidden="true"
            />
            {liveBadgeText}
          </span>
          {!done && <Timer started={session.started} />}
          <Link href="/settings" className={styles.settingsLink}>
            Auto-send {silenceSeconds}s · Settings
          </Link>
        </div>
      </header>

      <div className={styles.workspace}>
        <div className={styles.leftCol}>
          <section className={styles.stage} aria-label="AI interviewer stage">
            <div className={styles.stageTop}>
              <div className={styles.interviewerBadge}>
                <span className={styles.avatarMark} aria-hidden="true">S</span>
                <span>Socrates · AI Interviewer</span>
              </div>

              <div className={styles.candidatePip} aria-label="Your microphone status">
                <div className={styles.candidateMeta}>
                  <strong>You</strong>
                  <span>{micOn ? (mode === "chunked-server" ? "Chunked STT" : "Live speech") : "Mic off"}</span>
                </div>
                <div className={styles.meter} aria-hidden="true">
                  {meterHeights.map((h, idx) => (
                    <span key={idx} className={styles.meterBar} style={{ height: `${h}px` }} />
                  ))}
                </div>
              </div>
            </div>

            <div className={styles.orbArea}>
              <div className={`${styles.orbShell} ${orbClass}`} aria-hidden="true">
                <span className={styles.orbRing2} />
                <span className={styles.orbRing1} />
                <div className={styles.orbCore}>
                  <span className={styles.orbWaveBar} />
                  <span className={styles.orbWaveBar} />
                  <span className={styles.orbWaveBar} />
                  <span className={styles.orbWaveBar} />
                  <span className={styles.orbWaveBar} />
                </div>
              </div>
              <p className={styles.orbStateLabel} role="status" aria-live="polite">
                {orbStatusText}
              </p>
            </div>

            <div className={styles.captionWrap}>
              <div className={styles.captionBox} role="region" tabIndex={0} aria-label="Current interviewer line">
                <span className={styles.captionLabel}>Current line</span>
                <p className={styles.captionText}>{lastInterviewerLine}</p>
              </div>

              <div className={styles.controls} role="toolbar" aria-label="Interview controls">
                <button
                  type="button"
                  className={`${styles.ctrlBtn} ${micOn ? styles.ctrlMicActive : ""}`}
                  aria-label={micOn ? "Turn microphone off" : "Turn microphone on"}
                  aria-pressed={micOn}
                  disabled={done || waiting || retry}
                  onClick={() => void toggleMic()}
                  title={micOn ? "Turn mic off" : "Turn mic on"}
                >
                  <MicIcon active={micOn} />
                </button>

                <button
                  type="button"
                  className={`${styles.ctrlBtn} ${composerOpen ? styles.ctrlActive : ""}`}
                  aria-label="Type answer"
                  aria-pressed={composerOpen}
                  disabled={done}
                  onClick={() => {
                    setComposerOpen(open => !open);
                    window.setTimeout(() => textareaRef.current?.focus(), 0);
                  }}
                  title="Type / chat"
                >
                  <ChatIcon />
                </button>

                <button
                  type="button"
                  className={`${styles.ctrlBtn} ${!voiceMuted ? styles.ctrlActive : ""}`}
                  aria-label={voiceMuted ? "Unmute interviewer voice" : audioError ? "Retry interviewer audio" : "Replay interviewer line"}
                  disabled={done || waiting || micOn}
                  onClick={() => {
                    if (voiceMuted) {
                      setVoiceMuted(false);
                    } else {
                      setAudioError(false);
                      setReplayCount(n => n + 1);
                    }
                  }}
                  title={voiceMuted ? "Unmute interviewer voice" : "Replay current line"}
                >
                  <SpeakerIcon muted={voiceMuted} />
                </button>

                <button
                  type="button"
                  className={`${styles.ctrlBtn} ${styles.ctrlDanger}`}
                  aria-label="End interview"
                  disabled={done || waiting}
                  onClick={finish}
                  title="End interview"
                >
                  <EndIcon />
                </button>
              </div>
            </div>
          </section>

          <section className={styles.composerCard} aria-label="Your answer">
            {done ? (
              <div className={styles.endedBanner}>
                <div>
                  <strong>Interview ended.</strong>{" "}
                  <span className={styles.silenceHint} role="status">
                    {message || "Your report shows how you did and what to work on next."}
                  </span>
                </div>
                <Link
                  href={`/interviews/${caseId}/report/${session.sessionId}`}
                  className="primary"
                  onNavigate={event => {
                    event.preventDefault();
                    void openReport(session.sessionId);
                  }}
                >
                  See your report
                </Link>
              </div>
            ) : (
              <>
                <div className={styles.composerHeader}>
                  <div className={styles.composerTitle}>
                    <span>{micOn ? "Live transcription" : "Your response"}</span>
                    <span className={styles.modeBadge}>
                      {micOn
                        ? mode === "chunked-server"
                          ? "Text appears at each pause"
                          : "Live words"
                        : "Type or speak"}
                    </span>
                  </div>
                  <span className={styles.silenceHint}>
                    {silence.typing
                      ? "Typing mode · auto-send paused"
                      : `Auto-sends after ${silenceSeconds}s of silence`}
                  </span>
                </div>

                {micOn && (
                  // One place of a fixed height, so the room doesn't move while the student talks.
                  <div className={styles.voiceSlot}>
                    {counting ? (
                      <div className={styles.countdownBar} role="status" aria-live="polite">
                        <div className={styles.countdownRingWrap}>
                          <svg className={styles.countdownRing} width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
                            <circle className={styles.countdownTrack} cx="20" cy="20" r={RING_RADIUS} />
                            <circle
                              className={styles.countdownProgress}
                              cx="20"
                              cy="20"
                              r={RING_RADIUS}
                              strokeDasharray={RING_CIRCUMFERENCE}
                              strokeDashoffset={ringOffset}
                            />
                          </svg>
                          <span className={styles.countdownSec}>{countdownRemaining}s</span>
                        </div>
                        <div className={styles.countdownText}>
                          <strong>Sending in {countdownRemaining}s…</strong>
                          <span>Speak again or click Keep talking to cancel.</span>
                        </div>
                        <div className={styles.countdownActions}>
                          <button
                            type="button"
                            onClick={() => dispatchSilence({ type: "cancel_countdown" })}
                          >
                            Keep talking
                          </button>
                          <button
                            type="button"
                            className="primary"
                            onClick={() => void sendDraft()}
                          >
                            Send now
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className={styles.liveWords} aria-live="polite">
                        <span>{interim || (transcribing ? "Transcribing…" : "Listening…")}</span>
                      </p>
                    )}
                  </div>
                )}

                {composerOpen && (
                  <div className={styles.composerRow}>
                    <textarea
                      ref={textareaRef}
                      rows={3}
                      aria-label="Your answer"
                      placeholder={
                        micOn
                          ? "Speak naturally — live words appear here and stay editable…"
                          : "Type your answer or turn on the microphone…"
                      }
                      maxLength={5000}
                      value={draft}
                      readOnly={retry || waiting}
                      onFocus={() => {
                        if (micOn && draft.trim()) dispatchSilence({ type: "typing_start" });
                      }}
                      onChange={event => {
                        dispatchSilence({ type: "typing_start" });
                        editDraft(event.target.value);
                      }}
                      onKeyDown={event => {
                        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                          event.preventDefault();
                          sendButtonRef.current?.click();
                        }
                      }}
                    />

                    <div className={styles.composerActions}>
                      {clipFailed && !transcribing && !waiting && (
                        <>
                          <button type="button" onClick={() => void retryClips(false)}>
                            Retry transcription
                          </button>
                          <button type="button" onClick={() => void retryClips(true)}>
                            Leave it out
                          </button>
                        </>
                      )}
                      <button
                        ref={sendButtonRef}
                        type="button"
                        className="primary"
                        disabled={waiting || (!retry && !combinedSendable && !transcribing && !clipFailed && !(micOn && silence.hasSpeech))}
                        onClick={() => {
                          if (retry) {
                            const saved = sessionStorage.getItem(`${key}-sent`);
                            if (saved) void submit(session.sessionId, submission.parse(JSON.parse(saved)));
                            return;
                          }
                          void sendDraft();
                        }}
                      >
                        {retry ? "Retry send" : "Send"}
                      </button>
                    </div>
                  </div>
                )}

                <div className={styles.composerFooter}>
                  <span role="status">
                    {message ||
                      (micOn
                        ? "Pause to send. The microphone opens again after the interviewer speaks."
                        : session.mock
                          ? "Mock mode active · works without API keys. Cmd/Ctrl+Enter to send."
                          : "Cmd/Ctrl+Enter to send. Typing never auto-sends.")}
                  </span>
                  {!voiceMuted && (
                    <button
                      type="button"
                      className={styles.turnEditBtn}
                      onClick={() => setVoiceMuted(true)}
                    >
                      Mute voice
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        </div>

        <aside className={styles.panel} aria-label="Interview workspace panel">
          <div className={styles.tabBar} role="tablist" aria-label="Interview tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "transcript"}
              className={`${styles.tabBtn} ${activeTab === "transcript" ? styles.tabBtnActive : ""}`}
              onClick={() => setActiveTab("transcript")}
            >
              Transcript <span className={styles.tabBadge}>{session.lines.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "case"}
              className={`${styles.tabBtn} ${activeTab === "case" ? styles.tabBtnActive : ""}`}
              onClick={() => setActiveTab("case")}
            >
              Case {session.exhibit.length > 0 && <span className={styles.tabBadge}>1</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "notes"}
              className={`${styles.tabBtn} ${activeTab === "notes" ? styles.tabBtnActive : ""}`}
              onClick={() => setActiveTab("notes")}
            >
              Notes {notes.trim().length > 0 && <span className={styles.tabBadge}>•</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "whiteboard"}
              className={`${styles.tabBtn} ${activeTab === "whiteboard" ? styles.tabBtnActive : ""}`}
              onClick={() => setActiveTab("whiteboard")}
            >
              Whiteboard{" "}
              {boardState.board.nodes.length > 0 && (
                <span className={styles.tabBadge}>{boardState.board.nodes.length}</span>
              )}
            </button>
          </div>

          {activeTab === "transcript" && (
            <div className={styles.tabPanel} ref={logRef} role="log" aria-label="Live transcript">
              {session.lines.map((line, index) => {
                const displayText = editedTurns[index] ?? line.text;
                const isEdited = index in editedTurns;
                const isEditing = editingIndex === index;
                return (
                  <article
                    key={index}
                    className={`${styles.turnCard} ${line.candidate ? styles.turnMine : ""}`}
                  >
                    <div className={styles.turnHead}>
                      <span className={styles.turnNum}>{String(index + 1).padStart(2, "0")}</span>
                      <span className={styles.turnSpeaker}>{line.candidate ? "You" : "Interviewer"}</span>
                      {isEdited && <span className={styles.editedTag}>Edited</span>}
                      {line.candidate && !isEditing && (
                        <button
                          type="button"
                          className={styles.turnEditBtn}
                          onClick={() => startEditTurn(index, displayText)}
                        >
                          Edit
                        </button>
                      )}
                    </div>

                    {isEditing ? (
                      <div className={styles.inlineEdit}>
                        <textarea
                          rows={3}
                          aria-label={`Edit answer ${index + 1}`}
                          value={editingValue}
                          maxLength={5000}
                          onChange={e => setEditingValue(e.target.value)}
                        />
                        <div className={styles.inlineEditActions}>
                          <button
                            type="button"
                            className="primary"
                            disabled={!editingValue.trim()}
                            onClick={() => saveEditedTurn(index)}
                          >
                            Save edit
                          </button>
                          {!done && (
                            <button
                              type="button"
                              disabled={!editingValue.trim()}
                              onClick={() => loadEditedTurnToComposer(editingValue)}
                            >
                              Use in next turn
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingIndex(null);
                              setEditingValue("");
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className={styles.turnBody}>{displayText}</p>
                    )}
                  </article>
                );
              })}

              {micOn && (draft || interim) && (
                <article className={`${styles.turnCard} ${styles.turnMine} ${styles.turnDraft}`}>
                  <div className={styles.turnHead}>
                    <span className={styles.turnNum}>Live</span>
                    <span className={styles.turnSpeaker}>You (speaking…)</span>
                  </div>
                  <p className={styles.turnBody}>
                    {draft}
                    {draft && interim ? " " : ""}
                    {interim && <em>{interim}</em>}
                  </p>
                </article>
              )}

              {(busy === "Thinking…" || session.pending) && (
                <article className={styles.turnCard} role="status">
                  <div className={styles.turnHead}>
                    <span className={styles.turnNum}>…</span>
                    <span className={styles.turnSpeaker}>Interviewer</span>
                  </div>
                  <p className={styles.turnBody}>Thinking…</p>
                </article>
              )}
            </div>
          )}

          {activeTab === "case" && (
            <div className={styles.tabPanel} role="tabpanel" aria-label="Case prompt and exhibits">
              <div className={styles.caseCard}>
                <h2>Case prompt</h2>
                <div className={styles.caseChips}>
                  <span className={styles.caseChip}>{caseType}</span>
                  <span className={styles.caseChip}>{industry}</span>
                  <span className={styles.caseChip}>{done ? "Ended" : session.stage}</span>
                </div>
                <p className={styles.casePrompt}>{promptText}</p>
              </div>

              <div className={styles.caseCard}>
                <h2>Revealed exhibits</h2>
                {session.exhibit.length > 0 ? (
                  <div className={styles.tableWrap}>
                    <table className={styles.exhibitTable}>
                      <tbody>
                        {session.exhibit.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            {row.map((cell, cellIndex) =>
                              rowIndex === 0 ? <th key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>,
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={styles.emptyNote}>
                    No exhibits revealed yet. Ask clarifying questions or request data when you reach analysis.
                  </p>
                )}
              </div>
            </div>
          )}

          {activeTab === "notes" && (
            <div className={styles.tabPanel} role="tabpanel" aria-label="Session scratchpad">
              <div className={styles.notesHead}>
                <h2>Scratchpad</h2>
                <span className={styles.notesMeta}>Saved for this session · {notes.length} chars</span>
              </div>
              <div className={styles.quickChips}>
                <button type="button" className={styles.quickChip} onClick={() => appendNoteHeading("Structure")}>
                  + Structure
                </button>
                <button type="button" className={styles.quickChip} onClick={() => appendNoteHeading("Maths")}>
                  + Maths
                </button>
                <button type="button" className={styles.quickChip} onClick={() => appendNoteHeading("Hypothesis")}>
                  + Hypothesis
                </button>
              </div>
              <textarea
                className={styles.notesArea}
                aria-label="Session scratchpad notes"
                placeholder="Jot down your issue tree, clarifying facts, rough calculations, and final synthesis…"
                value={notes}
                onChange={e => editNotes(e.target.value)}
              />
            </div>
          )}

          {activeTab === "whiteboard" && whiteboardStatus !== "ready" && (
            <div className={styles.boardNotice} role={whiteboardStatus === "failed" ? "alert" : "status"}>
              {whiteboardStatus === "waiting" && <p>The whiteboard opens when the interview starts.</p>}
              {whiteboardStatus === "loading" && <p>Loading your whiteboard…</p>}
              {whiteboardStatus === "failed" && (
                <>
                  <p>Your whiteboard couldn’t be loaded. Anything you saved earlier hasn’t been changed.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setBoardLoad(null);
                      setBoardLoadAttempt(attempt => attempt + 1);
                    }}
                  >
                    Try again
                  </button>
                </>
              )}
            </div>
          )}

          {activeTab === "whiteboard" && whiteboardStatus === "ready" && (
            <Whiteboard
              state={boardState}
              onStateChange={setBoardState}
              saveStatus={boardSaveStatus}
              onRetrySave={() => {
                if (session?.sessionId) void persistBoard(session.sessionId, boardState.board);
              }}
            />
          )}
        </aside>
      </div>
    </main>
  );
}
