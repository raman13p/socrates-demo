"use client";

import type React from "react";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { MAX_EDGE_LABEL, MAX_EDGES, MAX_NODE_TEXT, MAX_NODES } from "@/whiteboard/schema";
import {
  addEdge,
  addNode,
  checkpoint,
  deleteEdge,
  deleteFocused,
  deleteNode,
  edgeAnchors,
  moveNode,
  NODE_HEIGHT,
  NODE_WIDTH,
  selectEdge,
  selectNode,
  undo,
  updateEdgeLabel,
  updateNodeText,
  type WhiteboardEditorState,
} from "@/whiteboard/state";
import styles from "./whiteboard.module.css";

type SaveStatus = "idle" | "saving" | "saved" | "error";

type DragNodeSession = {
  nodeId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

type DragEdgeSession = {
  fromId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  x: number;
  y: number;
  targetId: string | null;
  dragged: boolean;
};

function shortName(text: string, fallback: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > 22 ? `${clean.slice(0, 21)}…` : clean;
}

export default function Whiteboard({
  state,
  onStateChange,
  saveStatus,
  onRetrySave,
}: {
  state: WhiteboardEditorState;
  onStateChange: React.Dispatch<React.SetStateAction<WhiteboardEditorState>>;
  saveStatus: SaveStatus;
  onRetrySave: () => void;
}) {
  const markerPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const inputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragNodeRef = useRef<DragNodeSession | null>(null);
  const [dragEdge, setDragEdge] = useState<DragEdgeSession | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);

  const { board, past, selectedNodeId, selectedEdgeId } = state;

  const nodeMap = useMemo(() => {
    const map = new Map(board.nodes.map(node => [node.id, node]));
    return map;
  }, [board.nodes]);

  const activeConnectFrom = connectFromId && nodeMap.has(connectFromId) ? connectFromId : null;
  const selectedEdge = selectedEdgeId ? board.edges.find(e => e.id === selectedEdgeId) ?? null : null;

  const canvasSize = useMemo(() => {
    let maxX = 680;
    let maxY = 480;
    for (const node of board.nodes) {
      if (node.x + NODE_WIDTH + 96 > maxX) maxX = node.x + NODE_WIDTH + 96;
      if (node.y + NODE_HEIGHT + 96 > maxY) maxY = node.y + NODE_HEIGHT + 96;
    }
    return { width: maxX, height: maxY };
  }, [board.nodes]);

  const clientToCanvas = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }, []);

  const hitTestNode = useCallback(
    (canvasX: number, canvasY: number, excludeId: string): string | null => {
      for (let i = board.nodes.length - 1; i >= 0; i--) {
        const node = board.nodes[i];
        if (node.id === excludeId) continue;
        if (
          canvasX >= node.x - 8 &&
          canvasX <= node.x + NODE_WIDTH + 8 &&
          canvasY >= node.y - 8 &&
          canvasY <= node.y + NODE_HEIGHT + 8
        ) {
          return node.id;
        }
      }
      return null;
    },
    [board.nodes],
  );

  const handleAddBox = useCallback(
    (coords?: { x: number; y: number }) => {
      setConnectFromId(null);
      let createdId: string | null = null;
      onStateChange(prev => {
        const next = addNode(prev, coords);
        createdId = next.selectedNodeId;
        return next;
      });
      window.setTimeout(() => {
        if (createdId) inputRefs.current[createdId]?.focus();
      }, 0);
    },
    [onStateChange],
  );

  const handleDeleteSelected = useCallback((focusedEdgeId: string | null = null) => {
    setConnectFromId(null);
    onStateChange(prev => deleteFocused(prev, focusedEdgeId));
  }, [onStateChange]);

  const handleUndo = useCallback(() => {
    setConnectFromId(null);
    onStateChange(prev => undo(prev));
  }, [onStateChange]);

  const toggleConnectMode = useCallback(() => {
    if (activeConnectFrom) {
      setConnectFromId(null);
      return;
    }
    if (selectedNodeId && nodeMap.has(selectedNodeId)) {
      setConnectFromId(selectedNodeId);
    }
  }, [activeConnectFrom, nodeMap, selectedNodeId]);

  const handleCanvasDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target !== canvasRef.current) return;
    const pos = clientToCanvas(event.clientX, event.clientY);
    handleAddBox({
      x: Math.max(12, pos.x - NODE_WIDTH / 2),
      y: Math.max(12, pos.y - NODE_HEIGHT / 2),
    });
  };

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== canvasRef.current) return;
    setConnectFromId(null);
    onStateChange(prev => selectNode(prev, null));
  };

  const handleViewportKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const inTextField = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";
    if (inTextField) {
      if (event.key === "Escape") {
        event.preventDefault();
        target.blur();
        if (selectedNodeId) nodeRefs.current[selectedNodeId]?.focus();
      }
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      handleUndo();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setConnectFromId(null);
      onStateChange(prev => selectNode(prev, null));
      return;
    }

    if (event.key.toLowerCase() === "n" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      handleAddBox();
      return;
    }

    if (event.key.toLowerCase() === "c" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      toggleConnectMode();
      return;
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      const focusedEdgeId = target?.closest("[data-edge-id]")?.getAttribute("data-edge-id") ?? null;
      if (focusedEdgeId || selectedNodeId || selectedEdgeId) {
        event.preventDefault();
        handleDeleteSelected(focusedEdgeId);
        // The deleted arrow had the focus, so keep the keyboard on the board.
        if (focusedEdgeId) viewportRef.current?.focus();
      }
      return;
    }

    if (selectedNodeId && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
      const node = nodeMap.get(selectedNodeId);
      if (!node) return;
      event.preventDefault();
      const step = event.shiftKey ? 48 : 16;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      onStateChange(prev => moveNode(prev, selectedNodeId, Math.max(8, node.x + dx), Math.max(8, node.y + dy), true));
    }
  };

  const handleNodeHeaderPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
    nodeId: string,
    originX: number,
    originY: number,
  ) => {
    if ((event.target as HTMLElement).closest("button")) return;
    event.stopPropagation();
    if (activeConnectFrom && activeConnectFrom !== nodeId) {
      onStateChange(prev => addEdge(prev, activeConnectFrom, nodeId));
      setConnectFromId(null);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragNodeRef.current = {
      nodeId,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX,
      originY,
      moved: false,
    };
    onStateChange(prev => selectNode(prev, nodeId));
  };

  const handleNodeHeaderPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragNodeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    const firstMove = !drag.moved;
    drag.moved = true;
    const nextX = Math.max(8, drag.originX + dx);
    const nextY = Math.max(8, drag.originY + dy);
    onStateChange(prev => {
      const base = firstMove ? checkpoint(prev) : prev;
      return moveNode(base, drag.nodeId, nextX, nextY, false);
    });
  };

  const handleNodeHeaderPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragNodeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragNodeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleConnectorPointerDown = (event: React.PointerEvent<HTMLButtonElement>, fromId: string) => {
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const pt = clientToCanvas(event.clientX, event.clientY);
    setDragEdge({
      fromId,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      x: pt.x,
      y: pt.y,
      targetId: null,
      dragged: false,
    });
    onStateChange(prev => selectNode(prev, fromId));
  };

  const handleConnectorPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragEdge || dragEdge.pointerId !== event.pointerId) return;
    const pt = clientToCanvas(event.clientX, event.clientY);
    const dist = Math.hypot(event.clientX - dragEdge.startClientX, event.clientY - dragEdge.startClientY);
    const targetId = hitTestNode(pt.x, pt.y, dragEdge.fromId);
    setDragEdge(prev =>
      prev ? { ...prev, x: pt.x, y: pt.y, targetId, dragged: prev.dragged || dist >= 6 } : null,
    );
  };

  const handleConnectorPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragEdge || dragEdge.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const { fromId, targetId, dragged } = dragEdge;
    setDragEdge(null);
    if (dragged) {
      if (targetId && targetId !== fromId) {
        onStateChange(prev => addEdge(prev, fromId, targetId));
        setConnectFromId(null);
      }
    } else {
      // A simple click/tap on the connector handle toggles click-to-connect mode.
      setConnectFromId(prev => (prev === fromId ? null : fromId));
    }
  };

  const handleNodeSelectOrConnect = (nodeId: string) => {
    if (activeConnectFrom && activeConnectFrom !== nodeId) {
      onStateChange(prev => addEdge(prev, activeConnectFrom, nodeId));
      setConnectFromId(null);
      return;
    }
    onStateChange(prev => selectNode(prev, nodeId));
  };

  const arrowId = `wb-arrow-${markerPrefix}`;
  const arrowSelectedId = `wb-arrow-sel-${markerPrefix}`;

  const draftFromNode = dragEdge ? nodeMap.get(dragEdge.fromId) : null;
  const connectSourceNode = activeConnectFrom ? nodeMap.get(activeConnectFrom) : null;

  return (
    <div className={styles.wrap} role="tabpanel" aria-label="Whiteboard">
      <div className={styles.toolbar} role="toolbar" aria-label="Whiteboard tools">
        <div className={styles.toolGroup}>
          <button
            type="button"
            className={`primary ${styles.toolBtn}`}
            disabled={board.nodes.length >= MAX_NODES}
            onClick={() => handleAddBox()}
          >
            + Box
          </button>
          <button
            type="button"
            className={`${styles.toolBtn} ${activeConnectFrom ? styles.toolBtnActive : ""}`}
            disabled={(!selectedNodeId && !activeConnectFrom) || board.edges.length >= MAX_EDGES}
            aria-pressed={Boolean(activeConnectFrom)}
            onClick={toggleConnectMode}
            title="Connect selected box to another box (C)"
          >
            {activeConnectFrom ? "Cancel link" : "Connect"}
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            disabled={past.length === 0}
            onClick={handleUndo}
            title="Undo (Cmd/Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            disabled={!selectedNodeId && !selectedEdgeId}
            onClick={() => handleDeleteSelected()}
            title="Delete selected box or arrow"
          >
            Delete
          </button>
        </div>

        <div className={styles.statusArea} role="status" aria-live="polite">
          <span>
            {board.nodes.length}/{MAX_NODES} boxes · {board.edges.length} arrows
          </span>
          {saveStatus === "saving" && <span>· Saving…</span>}
          {saveStatus === "saved" && <span>· Saved</span>}
          {saveStatus === "error" && (
            <>
              <span className={styles.statusError}>· Save failed</span>
              <button type="button" className={styles.toolBtn} onClick={onRetrySave}>
                Retry
              </button>
            </>
          )}
        </div>
      </div>

      {connectSourceNode && (
        <div className={styles.contextBar} role="status">
          <span>
            Linking from <strong>{shortName(connectSourceNode.text, "Untitled box")}</strong> — tap or press Enter on
            a target box.
          </span>
          <button type="button" className={styles.toolBtn} onClick={() => setConnectFromId(null)}>
            Cancel
          </button>
        </div>
      )}

      {selectedEdge && !connectSourceNode && (
        <div className={styles.contextBar}>
          <label className={styles.contextLabel}>
            <span>
              Arrow:{" "}
              <strong>{shortName(nodeMap.get(selectedEdge.from)?.text ?? "", "Box")}</strong> →{" "}
              <strong>{shortName(nodeMap.get(selectedEdge.to)?.text ?? "", "Box")}</strong>
            </span>
            <input
              type="text"
              className={styles.contextInput}
              aria-label="Arrow label"
              placeholder="Optional arrow label…"
              maxLength={MAX_EDGE_LABEL}
              value={selectedEdge.label ?? ""}
              onFocus={() => onStateChange(prev => checkpoint(prev))}
              onChange={e => onStateChange(prev => updateEdgeLabel(prev, selectedEdge.id, e.target.value))}
            />
          </label>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => onStateChange(prev => deleteEdge(prev, selectedEdge.id))}
          >
            Remove
          </button>
        </div>
      )}

      <div
        ref={viewportRef}
        className={styles.viewport}
        tabIndex={0}
        aria-label="Whiteboard canvas. Press N to add a box, C to connect, arrow keys to move, Cmd or Ctrl Z to undo."
        onKeyDown={handleViewportKeyDown}
      >
        <div
          ref={canvasRef}
          className={styles.canvas}
          style={{ width: `${canvasSize.width}px`, height: `${canvasSize.height}px` }}
          onDoubleClick={handleCanvasDoubleClick}
          onPointerDown={handleCanvasPointerDown}
        >
          {board.nodes.length === 0 && (
            <div className={styles.emptyHint}>
              <div className={styles.emptyCard}>
                <strong>Map your case structure</strong>
                Click <strong>+ Box</strong>, double-click anywhere, or press <strong>N</strong>. Drag from a box&apos;s{" "}
                <strong>→</strong> handle onto another box to connect them. Your final board is read by the AI report.
              </div>
            </div>
          )}

          <svg
            className={styles.edgesSvg}
            width={canvasSize.width}
            height={canvasSize.height}
            aria-hidden="false"
          >
            <defs>
              <marker id={arrowId} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
                <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--muted)" />
              </marker>
              <marker id={arrowSelectedId} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
                <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--accent)" />
              </marker>
            </defs>

            {board.edges.map(edge => {
              const fromNode = nodeMap.get(edge.from);
              const toNode = nodeMap.get(edge.to);
              if (!fromNode || !toNode) return null;
              const { x1, y1, x2, y2 } = edgeAnchors(fromNode, toNode);
              const isSelected = edge.id === selectedEdgeId;
              const edgeDesc = `Arrow from ${shortName(fromNode.text, "box")} to ${shortName(toNode.text, "box")}${edge.label ? ` labelled ${edge.label}` : ""}`;
              return (
                <g
                  key={edge.id}
                  data-edge-id={edge.id}
                  role="button"
                  tabIndex={0}
                  aria-label={edgeDesc}
                  onClick={e => {
                    e.stopPropagation();
                    setConnectFromId(null);
                    onStateChange(prev => selectEdge(prev, edge.id));
                  }}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setConnectFromId(null);
                      onStateChange(prev => selectEdge(prev, edge.id));
                    }
                  }}
                >
                  <line x1={x1} y1={y1} x2={x2} y2={y2} className={styles.edgeHit} />
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    className={`${styles.edgeLine} ${isSelected ? styles.edgeLineSelected : ""}`}
                    markerEnd={`url(#${isSelected ? arrowSelectedId : arrowId})`}
                  />
                </g>
              );
            })}

            {dragEdge?.dragged && draftFromNode && (
              <line
                x1={draftFromNode.x + NODE_WIDTH}
                y1={draftFromNode.y + NODE_HEIGHT / 2}
                x2={dragEdge.x}
                y2={dragEdge.y}
                className={styles.edgeDraft}
                markerEnd={`url(#${arrowSelectedId})`}
              />
            )}
          </svg>

          {board.edges.map(edge => {
            const fromNode = nodeMap.get(edge.from);
            const toNode = nodeMap.get(edge.to);
            if (!fromNode || !toNode) return null;
            const isSelected = edge.id === selectedEdgeId;
            if (!edge.label && !isSelected) return null;
            const { mx, my } = edgeAnchors(fromNode, toNode);
            return (
              <button
                key={`label-${edge.id}`}
                type="button"
                className={`${styles.edgeLabelBtn} ${isSelected ? styles.edgeLabelSelected : ""}`}
                style={{ left: `${mx}px`, top: `${my}px` }}
                onClick={e => {
                  e.stopPropagation();
                  setConnectFromId(null);
                  onStateChange(prev => selectEdge(prev, edge.id));
                }}
              >
                {edge.label || "+ label"}
              </button>
            );
          })}

          {board.nodes.map((node, index) => {
            const isSelected = node.id === selectedNodeId;
            const isDropTarget = dragEdge?.dragged && dragEdge.targetId === node.id;
            const isConnectSource = activeConnectFrom === node.id;
            return (
              <div
                key={node.id}
                ref={el => {
                  nodeRefs.current[node.id] = el;
                }}
                tabIndex={0}
                role="group"
                aria-label={`Box ${index + 1}: ${node.text.trim() || "blank"}`}
                className={`${styles.node} ${isSelected ? styles.nodeSelected : ""} ${
                  isDropTarget ? styles.nodeDropTarget : ""
                } ${isConnectSource ? styles.nodeConnectSource : ""}`}
                style={{
                  left: `${node.x}px`,
                  top: `${node.y}px`,
                  width: `${NODE_WIDTH}px`,
                  height: `${NODE_HEIGHT}px`,
                }}
                onClick={e => {
                  e.stopPropagation();
                  handleNodeSelectOrConnect(node.id);
                }}
                onKeyDown={e => {
                  if ((e.target as HTMLElement).tagName === "TEXTAREA") return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (activeConnectFrom && activeConnectFrom !== node.id) {
                      onStateChange(prev => addEdge(prev, activeConnectFrom, node.id));
                      setConnectFromId(null);
                    } else {
                      inputRefs.current[node.id]?.focus();
                    }
                  }
                }}
              >
                <div
                  className={styles.nodeHeader}
                  onPointerDown={e => handleNodeHeaderPointerDown(e, node.id, node.x, node.y)}
                  onPointerMove={handleNodeHeaderPointerMove}
                  onPointerUp={handleNodeHeaderPointerUp}
                  onPointerCancel={handleNodeHeaderPointerUp}
                >
                  <span className={styles.nodeGrip}>⋮⋮ Box {index + 1}</span>
                  <button
                    type="button"
                    className={styles.nodeDelete}
                    aria-label={`Delete box ${index + 1}`}
                    onClick={e => {
                      e.stopPropagation();
                      if (connectFromId === node.id) setConnectFromId(null);
                      onStateChange(prev => deleteNode(prev, node.id));
                    }}
                  >
                    ×
                  </button>
                </div>

                <textarea
                  ref={el => {
                    inputRefs.current[node.id] = el;
                  }}
                  className={styles.nodeInput}
                  aria-label={`Text for box ${index + 1}`}
                  placeholder="Write idea…"
                  maxLength={MAX_NODE_TEXT}
                  value={node.text}
                  onPointerDown={e => e.stopPropagation()}
                  onFocus={() => {
                    onStateChange(prev => checkpoint(selectNode(prev, node.id)));
                  }}
                  onChange={e => onStateChange(prev => updateNodeText(prev, node.id, e.target.value))}
                />

                <button
                  type="button"
                  className={styles.connector}
                  aria-label={`Drag arrow from box ${index + 1}`}
                  title="Drag onto another box, or click to connect"
                  onPointerDown={e => handleConnectorPointerDown(e, node.id)}
                  onPointerMove={handleConnectorPointerMove}
                  onPointerUp={handleConnectorPointerUp}
                  onPointerCancel={handleConnectorPointerUp}
                  onClick={e => e.stopPropagation()}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      setConnectFromId(prev => (prev === node.id ? null : node.id));
                    }
                  }}
                >
                  →
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <p className={styles.hintFooter}>
        Drag top strip to move · Drag <strong>→</strong> handle onto another box to link · Keys: N box, C connect, Arrows
        move, Del remove, Cmd/Ctrl+Z undo.
      </p>
    </div>
  );
}
