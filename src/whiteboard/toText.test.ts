import test from "node:test";
import assert from "node:assert/strict";
import { BOARD_VERSION, emptyBoard, type WhiteboardData } from "./schema";
import { boardToText, summarizeBoard } from "./toText";

test("boardToText returns empty string for an empty board", () => {
  assert.equal(boardToText(emptyBoard()), "");
  assert.equal(summarizeBoard(emptyBoard()), null);
});

test("boardToText formats a tree with labelled arrows and normalized whitespace", () => {
  const board: WhiteboardData = {
    version: BOARD_VERSION,
    nodes: [
      { id: "root", text: "Profitability\ndrop", x: 20, y: 10 },
      { id: "rev", text: "Revenue", x: 220, y: 10 },
      { id: "cost", text: "Costs", x: 220, y: 120 },
      { id: "vol", text: "Volume", x: 420, y: 10 },
      { id: "price", text: "Price", x: 420, y: 90 },
    ],
    edges: [
      { id: "e1", from: "root", to: "rev" },
      { id: "e2", from: "root", to: "cost", label: "rising\ninput" },
      { id: "e3", from: "rev", to: "vol", label: "-20%" },
      { id: "e4", from: "rev", to: "price" },
    ],
  };

  assert.equal(
    boardToText(board),
    [
      "- Profitability drop",
      "  -> Revenue",
      "    -> [-20%] Volume",
      "    -> Price",
      "  -> [rising input] Costs",
    ].join("\n"),
  );
  assert.match(summarizeBoard(board) ?? "", /5 boxes and 4 arrows.*1 root: Profitability drop/);
});

test("boardToText handles multiple roots and loose boxes", () => {
  const board: WhiteboardData = {
    version: BOARD_VERSION,
    nodes: [
      { id: "r1", text: "Demand", x: 20, y: 10 },
      { id: "c1", text: "Segments", x: 220, y: 10 },
      { id: "r2", text: "Supply", x: 20, y: 140 },
      { id: "c2", text: "Capacity", x: 220, y: 140 },
      { id: "loose1", text: "Regulation", x: 20, y: 280 },
      { id: "loose2", text: "   ", x: 220, y: 280 },
    ],
    edges: [
      { id: "e1", from: "r1", to: "c1" },
      { id: "e2", from: "r2", to: "c2" },
    ],
  };

  assert.equal(
    boardToText(board),
    [
      "- Demand",
      "  -> Segments",
      "- Supply",
      "  -> Capacity",
      "",
      "Loose boxes:",
      "- Regulation",
      "- (blank)",
    ].join("\n"),
  );

  const onlyLoose: WhiteboardData = {
    version: BOARD_VERSION,
    nodes: [
      { id: "a", text: "Idea A", x: 10, y: 10 },
      { id: "b", text: "Idea B", x: 200, y: 10 },
    ],
    edges: [],
  };
  assert.equal(boardToText(onlyLoose), ["Loose boxes:", "- Idea A", "- Idea B"].join("\n"));
  assert.match(summarizeBoard(onlyLoose) ?? "", /2 boxes and 0 arrows \(all unconnected\)/);
});

test("boardToText terminates cleanly on reachable cycles, pure cycles, and converging DAGs", () => {
  const reachableCycle: WhiteboardData = {
    version: BOARD_VERSION,
    nodes: [
      { id: "root", text: "Churn", x: 10, y: 10 },
      { id: "a", text: "Low engagement", x: 200, y: 10 },
      { id: "b", text: "Fewer recommendations", x: 400, y: 10 },
    ],
    edges: [
      { id: "e1", from: "root", to: "a" },
      { id: "e2", from: "a", to: "b" },
      { id: "e3", from: "b", to: "a", label: "feedback loop" },
    ],
  };
  assert.equal(
    boardToText(reachableCycle),
    [
      "- Churn",
      "  -> Low engagement",
      "    -> Fewer recommendations",
      "      -> [feedback loop] Low engagement (cycle)",
    ].join("\n"),
  );

  const pureCycle: WhiteboardData = {
    version: BOARD_VERSION,
    nodes: [
      { id: "a", text: "Price cut", x: 10, y: 10 },
      { id: "b", text: "Competitor response", x: 200, y: 10 },
    ],
    edges: [
      { id: "e1", from: "a", to: "b" },
      { id: "e2", from: "b", to: "a" },
    ],
  };
  assert.equal(
    boardToText(pureCycle),
    [
      "- Price cut",
      "  -> Competitor response",
      "    -> Price cut (cycle)",
    ].join("\n"),
  );

  const diamond: WhiteboardData = {
    version: BOARD_VERSION,
    nodes: [
      { id: "root", text: "Margin", x: 0, y: 0 },
      { id: "a", text: "Channel A", x: 100, y: 0 },
      { id: "b", text: "Channel B", x: 100, y: 100 },
      { id: "shared", text: "Logistics", x: 250, y: 50 },
      { id: "leaf", text: "Fuel", x: 400, y: 50 },
    ],
    edges: [
      { id: "e1", from: "root", to: "a" },
      { id: "e2", from: "root", to: "b" },
      { id: "e3", from: "a", to: "shared" },
      { id: "e4", from: "b", to: "shared" },
      { id: "e5", from: "shared", to: "leaf" },
    ],
  };
  assert.equal(
    boardToText(diamond),
    [
      "- Margin",
      "  -> Channel A",
      "    -> Logistics",
      "      -> Fuel",
      "  -> Channel B",
      "    -> Logistics (see above)",
    ].join("\n"),
  );
});
