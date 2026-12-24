export function recordingFile(samples: Float32Array) {
  const pcm = new Int16Array(samples.length);
  samples.forEach((sample, i) => {
    pcm[i] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
  });
  return new File([pcm], "answer.pcm", { type: "application/octet-stream" });
}

export function elapsed(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

export function preferences(storage: Pick<Storage, "getItem">, userId?: string) {
  const prefix = userId ? `socrates.${userId}.` : "socrates.";
  const theme = storage.getItem(prefix + "theme");
  const speed = storage.getItem(prefix + "speed");
  return {
    theme: theme === "light" || theme === "dark" ? theme : "system",
    speed: speed === "0.9" || speed === "1.1" ? Number(speed) : 1,
    voice: storage.getItem(prefix + "voice") !== "off",
  };
}

export function clearPractice(local: Storage, session: Storage, userId?: string) {
  const prefix = userId ? `socrates.${userId}.` : "socrates.";
  local.removeItem(prefix + "completed");
  const sessionPrefix = userId ? `interview-${userId}-` : "interview-";
  for (const key of Object.keys(session)) {
    if (key.startsWith(sessionPrefix)) session.removeItem(key);
  }
}

export function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}
