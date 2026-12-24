// Room reads this key in the destination tab before calling openInterview.
export function prepareRetest(storage: Pick<Storage, "setItem">, userId: string, caseId: string, sessionId: string) {
  storage.setItem(`interview-${userId}-${caseId}`, sessionId);
}
