"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import { preferences, subscribe } from "@/app/interviews/audio";
import { speak, submitAttempt, submitRewrite, transcribe } from "../actions";

function Submit({ rewrite, busy }: { rewrite: boolean; busy: boolean }) {
  const { pending } = useFormStatus();
  return <button className="primary" disabled={pending || busy}>{pending ? "Saving…" : rewrite ? "Save rewrite" : "Submit"}</button>;
}

export default function AnswerForm({ parentId }: { parentId?: string }) {
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const initId = useCallback((input: HTMLInputElement | null) => {
    if (input) setId(input.value ||= crypto.randomUUID());
  }, []);
  return (
    <form action={parentId ? submitRewrite.bind(null, parentId) : submitAttempt}
      onSubmit={event => {
        if (busy) return event.preventDefault();
        const form = event.currentTarget;
        const field = form.elements.namedItem("answer");
        if (!(field instanceof HTMLTextAreaElement) || !field.value.trim()) {
          event.preventDefault();
          if (field instanceof HTMLTextAreaElement) {
            field.setCustomValidity("Type an answer first.");
            field.reportValidity();
          }
          return;
        }
        const id = form.elements.namedItem("id");
        if (id instanceof HTMLInputElement) {
          id.value ||= crypto.randomUUID();
          // A refresh during grading can recover the already saved answer.
          history.replaceState(null, "", "?attempt=" + id.value);
        }
      }}>
      <input type="hidden" name="id" ref={initId} />
      {!parentId && <Listen id={id} source="prompt" />}
      <label>
        <strong>{parentId ? "Rewrite" : "Your answer"}</strong>
        <textarea ref={field} name="answer" required maxLength={5000} rows={7}
          onInput={event => event.currentTarget.setCustomValidity("")} />
      </label>
      {!parentId && <Recorder id={id} field={field} setBusy={setBusy} />}
      <Submit rewrite={!!parentId} busy={busy} />
    </form>
  );
}

export function Listen({ id, source }: { id: string; source: "prompt" | "correction" }) {
  const enabled = useSyncExternalStore(subscribe, () => preferences(localStorage).voice, () => false);
  const [supported, setSupported] = useState<boolean>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    setSupported(!!player.current?.canPlayType("audio/mpeg") && !!player.current.canPlayType("audio/wav"));
    const audio = player.current;
    return () => {
      audio?.pause();
      if (audio?.src) URL.revokeObjectURL(audio.src);
    };
  }, []);

  async function listen() {
    setBusy(true);
    setMessage("");
    try {
      const result = await speak(id, source);
      const audio = player.current;
      if (!audio) return;
      if (!result) throw new Error("Speech unavailable");
      if ("limit" in result) return setMessage(result.limit);
      if (audio.src) URL.revokeObjectURL(audio.src);
      audio.src = URL.createObjectURL(result.audio);
      audio.playbackRate = preferences(localStorage).speed;
      audio.controls = true;
      if (result.mock) setMessage("Sample audio is silent.");
      await audio.play();
    } catch {
      setMessage("Could not play automatically. Try again or use the audio controls.");
    } finally {
      setBusy(false);
    }
  }

  return <p>
    {enabled && <button type="button" disabled={!supported || !id || busy} onClick={listen}>
      {busy ? "Loading…" : "Listen"}
    </button>}
    <audio ref={player} aria-label={source} />
    <span role="status">{enabled && supported === false ? "Audio playback unavailable in this browser." : message}</span>
  </p>;
}

async function recordingFile(chunks: Blob[]) {
  const context = new OfflineAudioContext(1, 1, 16000);
  const decoded = await context.decodeAudioData(await new Blob(chunks).arrayBuffer());
  if (decoded.duration > 30) throw new RangeError();
  const samples = decoded.getChannelData(0);
  const pcm = new Int16Array(samples.length);
  samples.forEach((sample, i) => { pcm[i] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767); });
  return new File([pcm], "answer.pcm", { type: "application/octet-stream" });
}

function Recorder({ id, field, setBusy }: {
  id: string; field: React.RefObject<HTMLTextAreaElement | null>; setBusy: (busy: boolean) => void;
}) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined"
      && typeof OfflineAudioContext !== "undefined",
    () => undefined,
  );
  const [message, setMessage] = useState("");
  const [phase, setPhase] = useState("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const { pending } = useFormStatus();
  useEffect(() => {
    return () => {
      const active = recorder.current;
      if (active) {
        active.onstop = null;
        active.stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  function finish(note: string) {
    setMessage(note);
    setPhase("idle");
    setBusy(false);
  }

  async function record() {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    setBusy(true);
    setMessage("");
    setPhase("Starting…");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!field.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const active = new MediaRecorder(stream);
      recorder.current = active;
      const chunks: Blob[] = [];
      active.ondataavailable = event => chunks.push(event.data);
      active.start();
      setPhase("Recording · Stop");
      // Leave headroom for encoder padding and timer jitter.
      const timer = setTimeout(() => {
        if (active.state === "recording") active.stop();
      }, 29000);
      active.onstop = async () => {
        clearTimeout(timer);
        active.stream.getTracks().forEach(track => track.stop());
        setPhase("Transcribing…");
        try {
          const result = await transcribe(id, await recordingFile(chunks));
          if ("error" in result) return finish(result.error);
          if (!result.text) return finish("No words were found. Try again or type your answer.");
          const box = field.current;
          if (!box) return;
          const next = box.value + (box.value && !/\s$/.test(box.value) ? " " : "") + result.text;
          if (next.length > box.maxLength) return finish("Transcript exceeds 5,000 characters. Try a shorter recording.");
          box.value = next;
          box.setCustomValidity("");
          finish(result.mock ? "Sample transcript added. Edit before submitting." : "Transcript added. Review before submitting.");
        } catch (error) {
          finish(error instanceof RangeError ? "Record up to 30 seconds at a time." : "Recording failed. Try again or type your answer.");
        }
      };
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      finish("Microphone unavailable. Check permissions or type your answer.");
    }
  }

  return <p>
    <button type="button" onClick={record}
      disabled={!id || !supported || pending || (phase !== "idle" && phase !== "Recording · Stop")}>
      {phase === "idle" ? "Record answer" : phase}
    </button>{" "}
    <small role="status">{supported === false ? "Microphone recording unavailable in this browser." : message || "Up to 30 seconds per recording."}</small>
  </p>;
}
