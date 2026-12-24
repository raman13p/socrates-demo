import test from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_VERSION,
  emptyBoard,
  MAX_COORD,
  MAX_EDGE_LABEL,
  MAX_EDGES,
  MAX_NODE_TEXT,
  MAX_NODES,
  whiteboardSchema,
} from "./schema";

test("whiteboardSchema accepts a valid board and emptyBoard", () => {
  assert.deepEqual(whiteboardSchema.parse(emptyBoard()), {
    version: BOARD_VERSION,
    nodes: [],
    edges: [],
  });

  const valid = {
    version: BOARD_VERSION,
    nodes: [
      { id: "n1", text: "Profitability", x: 40, y: 30 },
      { id: "n2", text: "Revenue", x: 260, y: 30 },
    ],
    edges: [{ id: "e1", from: "n1", to: "n2", label: "primary lever" }],
  };
  assert.deepEqual(whiteboardSchema.parse(valid), valid);
});

test("whiteboardSchema enforces count, length, version, and coordinate limits", () => {
  assert.throws(() => whiteboardSchema.parse({ version: 2, nodes: [], edges: [] }));
  assert.throws(() => whiteboardSchema.parse({ version: 1, nodes: [], edges: [], extra: true }));

  const tooManyNodes = Array.from({ length: MAX_NODES + 1 }, (_, i) => ({
    id: `n${i}`,
    text: `Box ${i}`,
    x: i * 10,
    y: 0,
  }));
  assert.throws(() => whiteboardSchema.parse({ version: 1, nodes: tooManyNodes, edges: [] }));

  const nodes = [
    { id: "n1", text: "A", x: 0, y: 0 },
    { id: "n2", text: "B", x: 100, y: 0 },
  ];
  const tooManyEdges = Array.from({ length: MAX_EDGES + 1 }, (_, i) => ({
    id: `e${i}`,
    from: "n1",
    to: "n2",
  }));
  assert.throws(() => whiteboardSchema.parse({ version: 1, nodes, edges: tooManyEdges }));

  assert.throws(() =>
    whiteboardSchema.parse({
      version: 1,
      nodes: [{ id: "n1", text: "a".repeat(MAX_NODE_TEXT + 1), x: 0, y: 0 }],
      edges: [],
    }),
  );

  assert.throws(() =>
    whiteboardSchema.parse({
      version: 1,
      nodes,
      edges: [{ id: "e1", from: "n1", to: "n2", label: "x".repeat(MAX_EDGE_LABEL + 1) }],
    }),
  );

  assert.throws(() =>
    whiteboardSchema.parse({
      version: 1,
      nodes: [{ id: "n1", text: "A", x: MAX_COORD + 1, y: 0 }],
      edges: [],
    }),
  );

  assert.throws(() =>
    whiteboardSchema.parse({
      version: 1,
      nodes: [{ id: "bad id!", text: "A", x: 0, y: 0 }],
      edges: [],
    }),
  );
});

test("whiteboardSchema rejects dangling edges and duplicate ids", () => {
  const nodes = [{ id: "n1", text: "Root", x: 0, y: 0 }];

  const danglingTo = whiteboardSchema.safeParse({
    version: 1,
    nodes,
    edges: [{ id: "e1", from: "n1", to: "missing" }],
  });
  assert.equal(danglingTo.success, false);

  const danglingFrom = whiteboardSchema.safeParse({
    version: 1,
    nodes,
    edges: [{ id: "e1", from: "missing", to: "n1" }],
  });
  assert.equal(danglingFrom.success, false);

  const dupNode = whiteboardSchema.safeParse({
    version: 1,
    nodes: [
      { id: "n1", text: "A", x: 0, y: 0 },
      { id: "n1", text: "B", x: 10, y: 10 },
    ],
    edges: [],
  });
  assert.equal(dupNode.success, false);

  const dupEdge = whiteboardSchema.safeParse({
    version: 1,
    nodes: [
      { id: "n1", text: "A", x: 0, y: 0 },
      { id: "n2", text: "B", x: 100, y: 0 },
    ],
    edges: [
      { id: "e1", from: "n1", to: "n2" },
      { id: "e1", from: "n2", to: "n1" },
    ],
  });
  assert.equal(dupEdge.success, false);
});
