import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { playInterviewerVoice } from "./interviewerVoice";

/** Stands in for the browser's sound and the voice route. */
function browser(t: TestContext, response: () => Response, state = "running") {
  const seen = { closed: 0, samples: 0 };
  class FakeAudioContext {
    state = state;
    currentTime = 0;
    destination = {};
    async resume() {}
    async close() { seen.closed++; }
    createBuffer(_channels: number, length: number) {
      seen.samples += length;
      return { duration: 0, copyToChannel() {} };
    }
    createBufferSource() {
      return { buffer: null, connect() {}, start() {} };
    }
  }
  const original = globalThis.AudioContext;
  Object.assign(globalThis, { AudioContext: FakeAudioContext });
  t.after(() => Object.assign(globalThis, { AudioContext: original }));
  t.mock.method(globalThis, "fetch", async () => response());
  return seen;
}

const play = (onStart = () => {}) => playInterviewerVoice("session", 1, new AbortController().signal, onStart);
const sound = (bytes: number) => new Response(new Uint8Array(bytes), { headers: { "Content-Type": "audio/pcm" } });

test("a line plays, and its sound is closed afterwards", async t => {
  const seen = browser(t, () => sound(8));
  let started = 0;
  assert.equal(await play(() => { started++; }), "played");
  assert.deepEqual({ started, ...seen }, { started: 1, closed: 1, samples: 4 });
});

test("every way playback can fail is reported, so the microphone can open", async t => {
  for (const response of [
    () => sound(0),
    () => new Response("no", { status: 500 }),
    () => { throw new Error("offline"); },
    () => Response.json({ unexpected: true }),
  ]) {
    const seen = browser(t, response);
    assert.equal(await play(), "failed");
    assert.equal(seen.closed, 1);
    t.mock.restoreAll();
  }
  browser(t, () => sound(8), "suspended");
  assert.equal(await play(), "failed");
  Object.assign(globalThis, { AudioContext: class { constructor() { throw new Error("no sound device"); } } });
  assert.equal(await play(), "failed");
});

test("a used-up voice limit is passed on", async t => {
  browser(t, () => Response.json({ limit: "Voice is off until tomorrow." }));
  assert.deepEqual(await play(), { limit: "Voice is off until tomorrow." });
});
