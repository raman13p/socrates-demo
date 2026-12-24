import {
  emptyBoard,
  MAX_COORD,
  MAX_EDGE_LABEL,
  MAX_EDGES,
  MAX_NODE_TEXT,
  MAX_NODES,
  MIN_COORD,
  type WhiteboardData,
  type WhiteboardEdge,
  type WhiteboardNode,
} from "./schema";

export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 84;
export const MAX_UNDO = 50;

export type WhiteboardEditorState = {
  board: WhiteboardData;
  past: WhiteboardData[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampCoord(value: number): number {
  return Math.round(clamp(value, MIN_COORD, MAX_COORD));
}

function boardsEqual(a: WhiteboardData, b: WhiteboardData): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  for (let i = 0; i < a.nodes.length; i++) {
    const na = a.nodes[i];
    const nb = b.nodes[i];
    if (na.id !== nb.id || na.text !== nb.text || na.x !== nb.x || na.y !== nb.y) return false;
  }
  for (let i = 0; i < a.edges.length; i++) {
    const ea = a.edges[i];
    const eb = b.edges[i];
    if (ea.id !== eb.id || ea.from !== eb.from || ea.to !== eb.to || ea.label !== eb.label) return false;
  }
  return true;
}

function pushUndo(past: WhiteboardData[], snapshot: WhiteboardData): WhiteboardData[] {
  const top = past.at(-1);
  if (top && boardsEqual(top, snapshot)) return past;
  const next = [...past, snapshot];
  return next.length > MAX_UNDO ? next.slice(next.length - MAX_UNDO) : next;
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEditorState(initial?: WhiteboardData): WhiteboardEditorState {
  return {
    board: initial ?? emptyBoard(),
    past: [],
    selectedNodeId: null,
    selectedEdgeId: null,
  };
}

export function checkpoint(state: WhiteboardEditorState): WhiteboardEditorState {
  return { ...state, past: pushUndo(state.past, state.board) };
}

export function nextNodePosition(board: WhiteboardData): { x: number; y: number } {
  const col = board.nodes.length % 2;
  const row = Math.floor(board.nodes.length / 2);
  return {
    x: col === 0 ? 24 : 236,
    y: clampCoord(24 + row * 124),
  };
}

export function addNode(
  state: WhiteboardEditorState,
  coords?: { x: number; y: number },
  id = makeId("n"),
): WhiteboardEditorState {
  if (state.board.nodes.length >= MAX_NODES) return state;
  const pos = coords ? { x: clampCoord(coords.x), y: clampCoord(coords.y) } : nextNodePosition(state.board);
  const node: WhiteboardNode = { id, text: "", x: pos.x, y: pos.y };
  return {
    board: { ...state.board, nodes: [...state.board.nodes, node] },
    past: pushUndo(state.past, state.board),
    selectedNodeId: id,
    selectedEdgeId: null,
  };
}

export function updateNodeText(
  state: WhiteboardEditorState,
  nodeId: string,
  text: string,
  recordUndo = false,
): WhiteboardEditorState {
  const clipped = text.slice(0, MAX_NODE_TEXT);
  const current = state.board.nodes.find(n => n.id === nodeId);
  if (!current || current.text === clipped) return state;
  return {
    ...state,
    past: recordUndo ? pushUndo(state.past, state.board) : state.past,
    board: {
      ...state.board,
      nodes: state.board.nodes.map(n => (n.id === nodeId ? { ...n, text: clipped } : n)),
    },
  };
}

export function moveNode(
  state: WhiteboardEditorState,
  nodeId: string,
  x: number,
  y: number,
  recordUndo = false,
): WhiteboardEditorState {
  const nx = clampCoord(x);
  const ny = clampCoord(y);
  const current = state.board.nodes.find(n => n.id === nodeId);
  if (!current || (current.x === nx && current.y === ny)) return state;
  return {
    ...state,
    past: recordUndo ? pushUndo(state.past, state.board) : state.past,
    board: {
      ...state.board,
      nodes: state.board.nodes.map(n => (n.id === nodeId ? { ...n, x: nx, y: ny } : n)),
    },
  };
}

export function deleteNode(state: WhiteboardEditorState, nodeId: string): WhiteboardEditorState {
  if (!state.board.nodes.some(n => n.id === nodeId)) return state;
  const nodes = state.board.nodes.filter(n => n.id !== nodeId);
  const edges = state.board.edges.filter(e => e.from !== nodeId && e.to !== nodeId);
  const selectedEdgeStillExists = state.selectedEdgeId !== null && edges.some(e => e.id === state.selectedEdgeId);
  return {
    board: { ...state.board, nodes, edges },
    past: pushUndo(state.past, state.board),
    selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
    selectedEdgeId: selectedEdgeStillExists ? state.selectedEdgeId : null,
  };
}

export function addEdge(
  state: WhiteboardEditorState,
  from: string,
  to: string,
  label?: string,
  id = makeId("e"),
): WhiteboardEditorState {
  if (from === to) return state;
  if (!state.board.nodes.some(n => n.id === from) || !state.board.nodes.some(n => n.id === to)) return state;
  const existing = state.board.edges.find(e => e.from === from && e.to === to);
  if (existing) {
    return { ...state, selectedNodeId: null, selectedEdgeId: existing.id };
  }
  if (state.board.edges.length >= MAX_EDGES) return state;
  const trimmedLabel = label?.trim().slice(0, MAX_EDGE_LABEL);
  const edge: WhiteboardEdge = trimmedLabel ? { id, from, to, label: trimmedLabel } : { id, from, to };
  return {
    board: { ...state.board, edges: [...state.board.edges, edge] },
    past: pushUndo(state.past, state.board),
    selectedNodeId: null,
    selectedEdgeId: id,
  };
}

export function updateEdgeLabel(
  state: WhiteboardEditorState,
  edgeId: string,
  label: string,
  recordUndo = false,
): WhiteboardEditorState {
  const current = state.board.edges.find(e => e.id === edgeId);
  if (!current) return state;
  const clipped = label.slice(0, MAX_EDGE_LABEL);
  const nextLabel = clipped.trim().length > 0 ? clipped : undefined;
  if (current.label === nextLabel) return state;
  return {
    ...state,
    past: recordUndo ? pushUndo(state.past, state.board) : state.past,
    board: {
      ...state.board,
      edges: state.board.edges.map(e => {
        if (e.id !== edgeId) return e;
        if (nextLabel === undefined) return { id: e.id, from: e.from, to: e.to };
        return { id: e.id, from: e.from, to: e.to, label: nextLabel };
      }),
    },
  };
}

export function deleteEdge(state: WhiteboardEditorState, edgeId: string): WhiteboardEditorState {
  if (!state.board.edges.some(e => e.id === edgeId)) return state;
  return {
    board: { ...state.board, edges: state.board.edges.filter(e => e.id !== edgeId) },
    past: pushUndo(state.past, state.board),
    selectedNodeId: state.selectedNodeId,
    selectedEdgeId: state.selectedEdgeId === edgeId ? null : state.selectedEdgeId,
  };
}

/** Delete acts on the focused arrow if there is one, and otherwise on the selection. */
export function deleteFocused(state: WhiteboardEditorState, focusedEdgeId: string | null): WhiteboardEditorState {
  if (focusedEdgeId) return deleteEdge(state, focusedEdgeId);
  if (state.selectedNodeId) return deleteNode(state, state.selectedNodeId);
  return state.selectedEdgeId ? deleteEdge(state, state.selectedEdgeId) : state;
}

export function undo(state: WhiteboardEditorState): WhiteboardEditorState {
  const past = [...state.past];
  while (past.length > 0) {
    const previous = past.pop();
    if (!previous) break;
    if (boardsEqual(previous, state.board)) continue;
    const nodeStillExists = state.selectedNodeId !== null && previous.nodes.some(n => n.id === state.selectedNodeId);
    const edgeStillExists = state.selectedEdgeId !== null && previous.edges.some(e => e.id === state.selectedEdgeId);
    return {
      board: previous,
      past,
      selectedNodeId: nodeStillExists ? state.selectedNodeId : null,
      selectedEdgeId: edgeStillExists ? state.selectedEdgeId : null,
    };
  }
  return state;
}

export function selectNode(state: WhiteboardEditorState, nodeId: string | null): WhiteboardEditorState {
  return { ...state, selectedNodeId: nodeId, selectedEdgeId: null };
}

export function selectEdge(state: WhiteboardEditorState, edgeId: string | null): WhiteboardEditorState {
  return { ...state, selectedNodeId: null, selectedEdgeId: edgeId };
}

export function edgeAnchors(
  from: Pick<WhiteboardNode, "x" | "y">,
  to: Pick<WhiteboardNode, "x" | "y">,
  width = NODE_WIDTH,
  height = NODE_HEIGHT,
): { x1: number; y1: number; x2: number; y2: number; mx: number; my: number } {
  const cx1 = from.x + width / 2;
  const cy1 = from.y + height / 2;
  const cx2 = to.x + width / 2;
  const cy2 = to.y + height / 2;
  const dx = cx2 - cx1;
  const dy = cy2 - cy1;

  if (dx === 0 && dy === 0) {
    return { x1: cx1, y1: cy1, x2: cx2, y2: cy2, mx: cx1, my: cy1 };
  }

  const hw = width / 2;
  const hh = height / 2;
  // Scale factor to reach the box perimeter along the center-to-center ray.
  const t1 = Math.min(
    dx !== 0 ? hw / Math.abs(dx) : Infinity,
    dy !== 0 ? hh / Math.abs(dy) : Infinity,
  );
  const t2 = Math.min(
    dx !== 0 ? (hw + 6) / Math.abs(dx) : Infinity,
    dy !== 0 ? (hh + 6) / Math.abs(dy) : Infinity,
  );

  const clampedT1 = Math.min(t1, 0.45);
  const clampedT2 = Math.min(t2, 0.45);

  const x1 = cx1 + dx * clampedT1;
  const y1 = cy1 + dy * clampedT1;
  const x2 = cx2 - dx * clampedT2;
  const y2 = cy2 - dy * clampedT2;

  return {
    x1,
    y1,
    x2,
    y2,
    mx: (x1 + x2) / 2,
    my: (y1 + y2) / 2,
  };
}
