"use server";

import { z } from "zod";
import { history, readBoard, saveBoard } from "@/interview/store";
import { requireUser } from "@/lib/auth/session";
import { emptyBoard, type WhiteboardData } from "@/whiteboard/schema";

async function assertOwnedSession(userId: string, sessionId: string): Promise<string> {
  const id = z.uuid().parse(sessionId);
  const start = (await history(userId, id))[0];
  if (start?.role !== "start") throw new Error("Invalid session");
  return id;
}

export async function loadWhiteboard(sessionId: string): Promise<WhiteboardData> {
  const user = await requireUser();
  const id = await assertOwnedSession(user.id, sessionId);
  return await readBoard(user.id, id) ?? emptyBoard();
}

export async function saveWhiteboard(sessionId: string, board: WhiteboardData): Promise<WhiteboardData> {
  const user = await requireUser();
  const id = await assertOwnedSession(user.id, sessionId);
  return await saveBoard(user.id, id, board);
}
