import assert from "node:assert/strict";
import test from "node:test";
import { boardStatus, loadBoard } from "./load";
import { emptyBoard } from "./schema";

test("the board can be drawn on only once the current session's board has loaded", () => {
  assert.equal(boardStatus(undefined, null), "waiting");
  assert.equal(boardStatus("one", null), "loading");
  assert.equal(boardStatus("two", { sessionId: "one", board: emptyBoard() }), "loading");
  assert.equal(boardStatus("one", { sessionId: "one", board: emptyBoard() }), "ready");
});

test("a failed load gives no board to save, and a retry can succeed", async () => {
  const saved = { ...emptyBoard(), nodes: [{ id: "n", text: "Costs", x: 0, y: 0 }] };
  let calls = 0;
  const load = async () => {
    if (++calls === 1) throw new Error("offline");
    return saved;
  };
  const failed = await loadBoard("one", load);
  assert.equal(failed.board, null);
  assert.equal(boardStatus("one", failed), "failed");
  const retried = await loadBoard("one", load);
  assert.equal(boardStatus("one", retried), "ready");
  assert.deepEqual(retried.board, saved);
});
