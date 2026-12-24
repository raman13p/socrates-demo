import type { WhiteboardData } from "./schema";

export type BoardLoad = { sessionId: string; board: WhiteboardData | null };

/** A failed load returns no board, so an empty one can never be mistaken for the saved one. */
export async function loadBoard(
  sessionId: string, load: (id: string) => Promise<WhiteboardData>,
): Promise<BoardLoad> {
  try {
    return { sessionId, board: await load(sessionId) };
  } catch {
    return { sessionId, board: null };
  }
}

/** The student may draw only on "ready". A result for another session counts as still loading. */
export function boardStatus(sessionId: string | undefined, result: BoardLoad | null) {
  if (!sessionId) return "waiting";
  if (result?.sessionId !== sessionId) return "loading";
  return result.board ? "ready" : "failed";
}
