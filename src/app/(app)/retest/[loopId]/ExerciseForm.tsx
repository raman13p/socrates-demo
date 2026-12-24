"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getSpeechRecognitionCtor,
  mergeTranscript,
  type BrowserSpeechRecognition,
} from "@/app/interviews/[caseId]/liveSpeech";
import { submitFix } from "../actions";

export default function ExerciseForm({ loopId }: { loopId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canDictate = useSyncExternalStore(() => () => {}, () => Boolean(getSpeechRecognitionCtor(window)), () => false);
  const [listening, setListening] = useState(false);
  // One request ID per answer makes a double click or retry safe.
  const requestId = useRef<string | null>(null);
  const recognition = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => () => recognition.current?.abort(), []);

  function dictate() {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const Ctor = getSpeechRecognitionCtor(window);
    if (!Ctor) return;
    const speech = new Ctor();
    speech.continuous = true;
    speech.interimResults = false;
    speech.lang = "en-IN";
    speech.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const said = event.results[i]?.[0]?.transcript ?? "";
        requestId.current = null;
        setText(current => mergeTranscript(current, said));
      }
    };
    speech.onerror = event => setError(`Dictation stopped: ${event.error}`);
    speech.onend = () => setListening(false);
    recognition.current = speech;
    speech.start();
    setListening(true);
  }

  async function submit() {
    if (listening) return;
    requestId.current ??= crypto.randomUUID();
    setBusy(true);
    setError("");
    try {
      await submitFix(loopId, requestId.current, text);
      router.refresh();
    } catch {
      setError("Couldn't send your answer. It is safe to try again.");
      setBusy(false);
    }
  }

  return <form style={{ display: "grid", gap: "var(--sm)" }} onSubmit={event => { event.preventDefault(); void submit(); }}>
    <label htmlFor="exercise">Your answer</label>
    <textarea id="exercise" rows={8} maxLength={5000} value={text} disabled={busy}
      onChange={event => { requestId.current = null; setText(event.target.value); }} />
    <div style={{ display: "flex", gap: "var(--sm)", flexWrap: "wrap" }}>
      {/* Recognition sends its last words just before it ends, so submitting waits for the end. */}
      <button type="submit" disabled={busy || listening || !text.trim()}>{busy ? "Getting feedback…" : "Submit for feedback"}</button>
      {canDictate && <button type="button" onClick={dictate} disabled={busy}>{listening ? "Stop dictation" : "Answer by voice"}</button>}
    </div>
    {listening && <p>Stop dictation to submit.</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
