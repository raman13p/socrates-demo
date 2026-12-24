import { z } from "zod";
import { pcmReader } from "./clips";

const RATE = 24_000;
const HEAD_START = 0.12; // seconds, so a small network delay doesn't break up the first words

const limitReached = z.object({ limit: z.string() });
type VoiceResult = "played" | "failed" | z.infer<typeof limitReached>;

/** Plays the interviewer's latest line as it arrives, and resolves when it has been heard. */
export async function playInterviewerVoice(sessionId: string, speed: number, signal: AbortSignal, onStart: () => void): Promise<VoiceResult> {
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    // Until the student has clicked something, the browser doesn't allow sound and this never resolves.
    await Promise.race([context.resume(), new Promise(resolve => setTimeout(resolve, 500))]);
    if (signal.aborted || context.state !== "running") return "failed";
    const response = await fetch(`/api/interviews/${sessionId}/voice?speed=${speed}`, { signal });
    if (response.headers.get("Content-Type")?.startsWith("application/json")) return limitReached.parse(await response.json());
    if (!response.ok || !response.body || response.headers.get("Content-Type") !== "audio/pcm") return "failed";
    const toSamples = pcmReader();
    const reader = response.body.getReader();
    let end = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if (signal.aborted) return "failed";
      const samples = toSamples(part.value);
      if (!samples.length) continue;
      const buffer = context.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      if (!end) onStart();
      const at = Math.max(end, context.currentTime + (end ? 0 : HEAD_START));
      source.start(at);
      end = at + buffer.duration;
    }
    if (!end) return "failed";
    const left = Math.max(0, end - context.currentTime) * 1000;
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, left);
      signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    return "played";
  } catch {
    return "failed";
  } finally {
    void context?.close();
  }
}
