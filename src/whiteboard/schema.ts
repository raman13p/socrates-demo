import { z } from "zod";

export const BOARD_VERSION = 1 as const;
export const MAX_NODES = 60;
export const MAX_EDGES = 120;
export const MAX_NODE_TEXT = 240;
export const MAX_EDGE_LABEL = 80;
export const MAX_ID_LENGTH = 64;
export const MIN_COORD = -10000;
export const MAX_COORD = 10000;

const idSchema = z
  .string()
  .min(1)
  .max(MAX_ID_LENGTH)
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid identifier");

export const whiteboardNodeSchema = z.strictObject({
  id: idSchema,
  text: z.string().max(MAX_NODE_TEXT),
  x: z.number().finite().min(MIN_COORD).max(MAX_COORD),
  y: z.number().finite().min(MIN_COORD).max(MAX_COORD),
});

export const whiteboardEdgeSchema = z.strictObject({
  id: idSchema,
  from: idSchema,
  to: idSchema,
  label: z.string().max(MAX_EDGE_LABEL).optional(),
});

export const whiteboardSchema = z
  .strictObject({
    version: z.literal(BOARD_VERSION),
    nodes: z.array(whiteboardNodeSchema).max(MAX_NODES),
    edges: z.array(whiteboardEdgeSchema).max(MAX_EDGES),
  })
  .superRefine((board, ctx) => {
    const nodeIds = new Set<string>();
    board.nodes.forEach((node, index) => {
      if (nodeIds.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate node id: ${node.id}`,
          path: ["nodes", index, "id"],
        });
      }
      nodeIds.add(node.id);
    });

    const edgeIds = new Set<string>();
    board.edges.forEach((edge, index) => {
      if (edgeIds.has(edge.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate edge id: ${edge.id}`,
          path: ["edges", index, "id"],
        });
      }
      edgeIds.add(edge.id);

      if (!nodeIds.has(edge.from)) {
        ctx.addIssue({
          code: "custom",
          message: `Dangling edge source: ${edge.from}`,
          path: ["edges", index, "from"],
        });
      }
      if (!nodeIds.has(edge.to)) {
        ctx.addIssue({
          code: "custom",
          message: `Dangling edge target: ${edge.to}`,
          path: ["edges", index, "to"],
        });
      }
    });
  });

export type WhiteboardNode = z.infer<typeof whiteboardNodeSchema>;
export type WhiteboardEdge = z.infer<typeof whiteboardEdgeSchema>;
export type WhiteboardData = z.infer<typeof whiteboardSchema>;

export function emptyBoard(): WhiteboardData {
  return { version: BOARD_VERSION, nodes: [], edges: [] };
}
