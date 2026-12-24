import type { WhiteboardData, WhiteboardEdge, WhiteboardNode } from "./schema";

function cleanInline(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function nodeLabel(node: WhiteboardNode): string {
  return cleanInline(node.text) || "(blank)";
}

function compareNodes(a: WhiteboardNode, b: WhiteboardNode): number {
  return a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);
}

export function boardToText(board: WhiteboardData): string {
  if (board.nodes.length === 0) return "";

  const nodeMap = new Map<string, WhiteboardNode>();
  for (const node of board.nodes) nodeMap.set(node.id, node);

  const outgoing = new Map<string, WhiteboardEdge[]>();
  const inDegree = new Map<string, number>();
  for (const node of board.nodes) {
    outgoing.set(node.id, []);
    inDegree.set(node.id, 0);
  }

  for (const edge of board.edges) {
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue;
    outgoing.get(edge.from)?.push(edge);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  for (const edges of outgoing.values()) {
    edges.sort((a, b) => {
      const targetA = nodeMap.get(a.to);
      const targetB = nodeMap.get(b.to);
      if (targetA && targetB) {
        const cmp = compareNodes(targetA, targetB);
        if (cmp !== 0) return cmp;
      }
      return (a.label ?? "").localeCompare(b.label ?? "") || a.id.localeCompare(b.id);
    });
  }

  const sortedNodes = [...board.nodes].sort(compareNodes);
  const roots: WhiteboardNode[] = [];
  const loose: WhiteboardNode[] = [];
  const connected: WhiteboardNode[] = [];

  for (const node of sortedNodes) {
    const degIn = inDegree.get(node.id) ?? 0;
    const degOut = outgoing.get(node.id)?.length ?? 0;
    if (degIn === 0 && degOut === 0) {
      loose.push(node);
    } else {
      connected.push(node);
      if (degIn === 0) roots.push(node);
    }
  }

  const lines: string[] = [];
  const visited = new Set<string>();
  const expanded = new Set<string>();

  function expand(nodeId: string, depth: number, ancestors: Set<string>) {
    visited.add(nodeId);
    expanded.add(nodeId);
    const edges = outgoing.get(nodeId) ?? [];
    for (const edge of edges) {
      const target = nodeMap.get(edge.to);
      if (!target) continue;
      const indent = "  ".repeat(depth);
      const rawLabel = edge.label ? cleanInline(edge.label) : "";
      const prefix = rawLabel ? `[${rawLabel}] ` : "";
      const targetName = nodeLabel(target);

      if (ancestors.has(target.id)) {
        lines.push(`${indent}-> ${prefix}${targetName} (cycle)`);
        continue;
      }

      const targetHasChildren = (outgoing.get(target.id)?.length ?? 0) > 0;
      if (expanded.has(target.id) && targetHasChildren) {
        lines.push(`${indent}-> ${prefix}${targetName} (see above)`);
        continue;
      }

      lines.push(`${indent}-> ${prefix}${targetName}`);
      if (targetHasChildren) {
        ancestors.add(target.id);
        expand(target.id, depth + 1, ancestors);
        ancestors.delete(target.id);
      } else {
        visited.add(target.id);
      }
    }
  }

  function startTree(root: WhiteboardNode) {
    lines.push(`- ${nodeLabel(root)}`);
    const ancestors = new Set<string>([root.id]);
    expand(root.id, 1, ancestors);
  }

  for (const root of roots) {
    startTree(root);
  }

  // Pick up pure cycles where every node in the component has in-degree >= 1.
  for (const node of connected) {
    if (!visited.has(node.id)) {
      startTree(node);
    }
  }

  if (loose.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("Loose boxes:");
    for (const node of loose) {
      lines.push(`- ${nodeLabel(node)}`);
    }
  }

  return lines.join("\n");
}

export function summarizeBoard(board: WhiteboardData): string | null {
  if (board.nodes.length === 0) return null;
  const nodeIds = new Set(board.nodes.map(n => n.id));
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const node of board.nodes) {
    inDegree.set(node.id, 0);
    outDegree.set(node.id, 0);
  }
  let validEdges = 0;
  for (const edge of board.edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    validEdges++;
    outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const sorted = [...board.nodes].sort(compareNodes);
  const roots = sorted.filter(n => (inDegree.get(n.id) ?? 0) === 0 && (outDegree.get(n.id) ?? 0) > 0);
  const loose = sorted.filter(n => (inDegree.get(n.id) ?? 0) === 0 && (outDegree.get(n.id) ?? 0) === 0);

  const boxWord = board.nodes.length === 1 ? "box" : "boxes";
  const arrowWord = validEdges === 1 ? "arrow" : "arrows";
  const parts = [`Whiteboard shows ${board.nodes.length} ${boxWord} and ${validEdges} ${arrowWord}`];
  if (roots.length > 0) {
    const names = roots.slice(0, 3).map(nodeLabel).join(", ");
    parts.push(`(${roots.length} root${roots.length === 1 ? "" : "s"}: ${names}${loose.length > 0 ? `; ${loose.length} loose` : ""})`);
  } else if (loose.length === board.nodes.length) {
    parts.push("(all unconnected)");
  }
  return `${parts.join(" ")}.`;
}
