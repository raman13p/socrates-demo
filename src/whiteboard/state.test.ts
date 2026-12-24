import test from "node:test";
import assert from "node:assert/strict";
import {
  addEdge,
  addNode,
  checkpoint,
  createEditorState,
  deleteEdge,
  deleteFocused,
  deleteNode,
  edgeAnchors,
  moveNode,
  undo,
  updateEdgeLabel,
  updateNodeText,
} from "./state";
import { BOARD_VERSION } from "./schema";

test("editor state supports add, edit, move, connect, label, delete cascading, and undo", () => {
  let state = createEditorState();
  state = addNode(state, { x: 20, y: 30 }, "n1");
  state = checkpoint(state);
  state = updateNodeText(state, "n1", "Profit");
  state = addNode(state, { x: 260, y: 30 }, "n2");
  state = updateNodeText(state, "n2", "Costs");

  // Self-loop is ignored
  state = addEdge(state, "n1", "n1");
  assert.equal(state.board.edges.length, 0);

  state = addEdge(state, "n1", "n2", "main driver", "e1");
  assert.equal(state.board.edges.length, 1);
  assert.equal(state.board.edges[0].label, "main driver");

  // Updating edge label to blank clears optional label property
  state = updateEdgeLabel(state, "e1", "   ", true);
  assert.equal("label" in state.board.edges[0], false);

  // Move node with undo
  state = moveNode(state, "n2", 320, 90, true);
  assert.equal(state.board.nodes[1].x, 320);

  // Deleting node removes attached edges too
  state = deleteNode(state, "n1");
  assert.equal(state.board.nodes.length, 1);
  assert.equal(state.board.edges.length, 0);

  // Undo restores node and attached edge
  state = undo(state);
  assert.equal(state.board.nodes.length, 2);
  assert.equal(state.board.edges.length, 1);

  // Undo restores previous position
  state = undo(state);
  assert.equal(state.board.nodes[1].x, 260);

  // Deleting edge leaves nodes intact
  state = deleteEdge(state, "e1");
  assert.equal(state.board.nodes.length, 2);
  assert.equal(state.board.edges.length, 0);
});

test("edgeAnchors connects box boundaries along center ray", () => {
  const a = edgeAnchors({ x: 0, y: 0 }, { x: 300, y: 0 }, 100, 60);
  assert.equal(a.x1, 100);
  assert.equal(a.y1, 30);
  assert.equal(a.x2, 294);
  assert.equal(a.y2, 30);
  assert.equal(a.mx, 197);
  assert.equal(a.my, 30);
});

test("Delete on a focused arrow removes only that arrow, even while a box is selected", () => {
  const board = {
    version: BOARD_VERSION,
    nodes: [{ id: "a", text: "Costs", x: 0, y: 0 }, { id: "b", text: "Revenue", x: 300, y: 0 }],
    edges: [{ id: "e", from: "a", to: "b" }],
  };
  const state = { ...createEditorState(board), selectedNodeId: "a" };
  const next = deleteFocused(state, "e");
  assert.deepEqual(next.board.edges, []);
  assert.deepEqual(next.board.nodes, board.nodes);
  assert.equal(next.selectedNodeId, "a");
  // With no arrow focused, Delete still removes the selected box.
  assert.deepEqual(deleteFocused(state, null).board.nodes.map(node => node.id), ["b"]);
});
