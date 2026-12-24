"use client";

import { useEffect, useRef, useState } from "react";
import { clearPractice } from "@/app/interviews/audio";
import { clampSilenceSeconds } from "@/app/interviews/silence";
import type { UserSettings } from "@/lib/settings/store";
import { saveSettings, signOutAction } from "./actions";

function MicrophoneTest() {
  const player = useRef<HTMLAudioElement>(null);
  const cleanup = useRef(() => {});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => () => cleanup.current(), []);

  async function test() {
    cleanup.current();
    setBusy(true);
    setMessage("Waiting for microphone access…");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const stop = () => stream?.getTracks().forEach(track => track.stop());
      const audio = player.current;
      if (!audio) return stop();
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      recorder.onstop = () => {
        stop();
        setBusy(false);
        audio.src = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
        audio.controls = true;
        setMessage("Listen back to check your volume.");
        audio.play().catch(() => setMessage("Press play to listen to your recording."));
      };
      recorder.start();
      setMessage("Recording for 3 seconds…");
      const timer = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 3000);
      cleanup.current = () => {
        clearTimeout(timer);
        recorder.onstop = null;
        stop();
        audio.pause();
        if (audio.src) URL.revokeObjectURL(audio.src);
        audio.removeAttribute("src");
        audio.controls = false;
      };
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      setBusy(false);
      setMessage("Microphone unavailable. Check your browser permissions and try again.");
    }
  }

  return (
    <section className="progress">
      <h2>Microphone test</h2>
      <p>Speak for 3 seconds, then listen back. The recording stays in this tab.</p>
      <p><button disabled={busy} onClick={test}>Test microphone</button></p>
      <p role="status">{message}</p>
      <audio ref={player} aria-label="Microphone test recording" />
    </section>
  );
}

export default function SettingsClient({
  userId,
  email,
  initialSettings,
}: {
  userId: string;
  email: string;
  initialSettings: UserSettings;
}) {
  const [saved, setSaved] = useState<UserSettings>(initialSettings);
  const [status, setStatus] = useState("");
  const [message, setMessage] = useState("");

  async function update(next: UserSettings) {
    setSaved(next);
    setStatus("Saving…");
    localStorage.setItem(`socrates.${userId}.theme`, next.theme);
    localStorage.setItem(`socrates.${userId}.voice`, next.voice ? "on" : "off");
    localStorage.setItem(`socrates.${userId}.speed`, String(next.speed));
    localStorage.setItem(`socrates.${userId}.silenceSeconds`, String(clampSilenceSeconds(next.silenceSeconds)));
    window.dispatchEvent(new Event("storage"));
    try {
      const persisted = await saveSettings(next);
      setSaved(persisted);
      setStatus("Saved to your account.");
    } catch {
      setStatus("Could not save preferences. Refresh and try again.");
    }
  }

  function clear() {
    if (!confirm("Remove local practice data, including unsent answers in this tab? This cannot be undone.")) return;
    clearPractice(localStorage, sessionStorage, userId);
    setMessage("Local practice data cleared.");
  }

  return (
    <>
      <h1>Settings</h1>
      <p>Preferences are saved to your account ({email}).</p>
      <div style={{ display: "grid", gap: "var(--lg)", marginTop: "var(--xl)", gridTemplateColumns: "minmax(0, 1fr)" }}>
        <section className="progress">
          <h2>Account</h2>
          <p>Signed in as <strong>{email}</strong>.</p>
          <form action={signOutAction} style={{ marginTop: "var(--md)" }}>
            <button type="submit">Sign out</button>
          </form>
        </section>
        <section className="progress">
          <h2>Practice preferences</h2>
          <p>
            <label>
              Theme
              <select
                value={saved.theme}
                onChange={e => {
                  const value = e.target.value;
                  if (value === "system" || value === "light" || value === "dark") {
                    void update({ ...saved, theme: value });
                  }
                }}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          </p>
          <label>
            Interviewer voice
            <select
              value={saved.voice ? "on" : "off"}
              onChange={e => void update({ ...saved, voice: e.target.value !== "off" })}
            >
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </label>
          <label>
            Speaking speed
            <select
              value={saved.speed}
              onChange={e => {
                const value = Number(e.target.value);
                if (value === 0.9 || value === 1 || value === 1.1) {
                  void update({ ...saved, speed: value });
                }
              }}
            >
              {[0.9, 1, 1.1].map(speed => <option key={speed} value={speed}>{speed}×</option>)}
            </select>
          </label>
          <label>
            Send after silence
            <select
              value={clampSilenceSeconds(saved.silenceSeconds)}
              onChange={e => {
                const value = clampSilenceSeconds(Number(e.target.value));
                void update({ ...saved, silenceSeconds: value });
              }}
            >
              {[5, 6, 7, 8, 9, 10].map(seconds => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds{seconds === 6 ? " (default)" : ""}
                </option>
              ))}
            </select>
          </label>
          {status && <p role="status">{status}</p>}
        </section>
        <MicrophoneTest />
        <section className="progress">
          <h2>Local practice data</h2>
          <p>Remove the completion marker in this browser and interview drafts and resume links in this tab. Your account preferences and server records stay intact.</p>
          <p><button style={{ color: "var(--danger)" }} onClick={clear}>Clear my local practice data</button></p>
          <p role="status">{message}</p>
        </section>
      </div>
    </>
  );
}
