import { z } from "zod";
import { interviewerLine } from "@/interview/engine";
import { getCurrentUser } from "@/lib/auth/session";
import { forStudent, SpendLimitError } from "@/lib/llm/budget";
import { allowSpeech, logSpeech, streamVoice, voiceIsLive } from "@/lib/llm/speech";

const speeds = z.enum(["0.9", "1", "1.1"]).catch("1").transform(Number);

/** The interviewer's latest line, spoken. Only the student whose interview it is can hear it. */
export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const id = z.uuid().safeParse((await params).sessionId);
  const line = id.success ? await interviewerLine(user.id, id.data) : null;
  if (!id.success || !line) return new Response(null, { status: 404 });
  if (!voiceIsLive()) return new Response(null, { status: 503 });
  if (!allowSpeech()) return new Response(null, { status: 429 });
  const speed = speeds.parse(new URL(request.url).searchParams.get("speed"));
  try {
    const audio = await forStudent(user.id, () => streamVoice(line, speed, run => logSpeech(id.data, run)));
    if (!audio) return new Response(null, { status: 502 });
    return new Response(audio, { headers: { "Content-Type": "audio/pcm", "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof SpendLimitError) return Response.json({ limit: error.message }, { status: 429 });
    throw error;
  }
}
