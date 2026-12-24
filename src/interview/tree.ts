import "server-only";

export type DecisionTree = {
  nodes: { id: string; label: string; parentId: string | null }[];
};

type Branch = { label: string; children: Branch[] };

const FRAMEWORK_RE = /^### .*framework|!\[Framework|!\[.*?\]\(images\/tree\./i;
// Blocks beside the framework that aren't part of it. Their bullets are left out until the next lead-in line.
const ASIDE_RE = /^(?:source tips?|tips?|insights|notes?|(?:framework )?calculations?|valuation formulas|formula|starting assumption)\b/i;
const FORMULA_RE = /[=≈÷]/;
const FIGURE_RE = /^(?:sub)?total\b|:\s*~?[₹$]?[\d,.]+\s*[a-z%]*$/i;
const NOTE_RE = /^(?:figures|formula|calculations?|assumptions?|anchors)\b|\bnotes?:/i;
const ARROW_RE = /\s*(?:->|→)\s*/;
// Notes to the interviewer, or describing what a candidate should do.
const GUIDANCE_RE =
  /^(?:transition statement:|framework should|a simple .*framework is effective|interviewer\s+guidance|guidance\s*:|framework\s+discussion\b|case\s+development\s*:|source\s+tips?\s*:)|\b(?:interviewer\s+guidance|the\s+interviewer|brownie\s+points|(?:(?:a|the)\s+)?(?:(?:good|strong|ideal|excellent|best)\s+)?(?:candidates?|interviewees?)\s+(?:should|will|would|could|can|must|might|may|answers?|framed|used|broke|highlighted|just\s+stated|recommends?|himself|herself)|(?:allow|ask|push|probe|guide|steer|lead|redirect|if|when|once)\s+(?:the\s+)?(?:candidates?|interviewees?)|(?:a\s+(?:good|strong|ideal|excellent)|the)\s+framework\s+(?:will|would|should))\b/i;

function clean(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replaceAll("**", "").trim();
}

// "Value Chain: A → B → C → D" is a branch whose steps are its children.
function readFlow(text: string, title: string): Branch | null {
  const [, name, steps] = /^(?:([^:→]*?):\s+)?(.+)$/.exec(text) ?? [];
  const parts = (steps ?? "").split(ARROW_RE).map(part => part.trim()).filter(Boolean);
  if (parts.length < 4 || /[=;]/.test(text)) return null;
  return { label: name?.trim() || title, children: parts.map(label => ({ label, children: [] })) };
}

// Each row is a branch, and each of its cells a child named after the column.
function readTable(section: string): Branch[] {
  const [header, , ...rows] = section.split("\n").filter(line => line.startsWith("|"))
    .map(line => line.split("|").slice(1, -1).map(clean));
  return rows.map(([label, ...cells]) => ({
    label,
    children: cells.flatMap((cell, i) => cell ? [{ label: `${header[i + 1]}: ${cell}`, children: [] }] : []),
  }));
}

function readSection(section: string): Branch[] {
  const roots: Branch[] = [];
  const parents: { indent: number; branch: Branch }[] = [];
  const heading = /^### (.+)$/m.exec(section)?.[1].replace(/\s*[—-]\s*PDF.*$/, "") ?? "";
  let title = /flow|chain|journey/i.test(heading) ? heading : "Process flow";
  let aside = false;
  for (const line of section.split("\n")) {
    const bullet = /^( *)[-*+]\s+(.+)$/.exec(line);
    if (!bullet) {
      const text = clean(line);
      if (!text || line.startsWith("#") || line.startsWith("|")) continue;
      parents.length = 0;
      aside = text.endsWith(":") && ASIDE_RE.test(text);
      const flow = aside ? null : readFlow(text, title);
      if (flow) roots.push(flow);
      if (text.endsWith(":")) title = text.slice(0, -1).trim();
      continue;
    }
    if (aside) continue;
    const indent = bullet[1].length;
    while (parents.length && parents[parents.length - 1].indent >= indent) parents.pop();
    const label = clean(bullet[2]);
    if (!label || label === "[UNCLEAR]") continue;
    const siblings = parents.at(-1)?.branch.children ?? roots;
    // A step of a flow can have its own bullets further down.
    const step = parents.length ? siblings.find(item => item.label === label && !item.children.length) : undefined;
    const branch = step ?? (parents.length ? null : readFlow(label, title)) ?? { label, children: [] };
    if (!step) siblings.push(branch);
    parents.push({ indent, branch });
  }
  return roots;
}

// A flow under a branch: a named one keeps its name, and one that is all the branch holds gives the branch its steps.
// One with numbers in it is a line of working, which stays whole.
function splitFlows(children: Branch[]): Branch[] {
  return children.flatMap(({ label, children: own }) => {
    const branch = { label, children: splitFlows(own) };
    if (/\d/.test(label)) return [branch];
    const [, name, rest = label] = /^(.*?):\s+(.+)$/.exec(label) ?? [];
    const steps = rest.split(ARROW_RE).map(step => step.replaceAll("`", "").trim()).filter(Boolean);
    if (steps.length < 4 || (!name && (children.length > 1 || own.length))) return [branch];
    const added = steps.filter(step => !own.some(child => child.label === step)).map(step => ({ label: step, children: [] }));
    return name ? [{ label: name, children: [...added, ...branch.children] }] : added;
  });
}

// A formula, figure or note that stands beside the framework rather than inside a branch.
function isWorking({ label, children }: Branch): boolean {
  // Estimation cases write sums inside real branches, so a branch with children is never judged by them.
  return NOTE_RE.test(label) || (!children.length && (FORMULA_RE.test(label) || FIGURE_RE.test(label)));
}

function withoutGuidance(branches: Branch[]): Branch[] {
  return branches.filter(({ label }) => !GUIDANCE_RE.test(label))
    .map(({ label, children }) => ({ label, children: withoutGuidance(children) }));
}

const hasDepth = (branches: Branch[]) => branches.some(({ children }) => children.length > 0);

export function parseTree(solution: string): DecisionTree | null {
  const sections = solution.split(/(?=^### )/m);
  const frameworks = sections.filter(section => FRAMEWORK_RE.test(section) && !/^### .*\b(?:notes?|guidance|calculations?|assumptions?|follow-up)\b/i.test(section));
  let roots = frameworks.flatMap(readSection);
  if (!hasDepth(roots)) roots = frameworks.flatMap(readTable);
  // Only a case with no framework falls back to its summary, written before the first heading.
  if (!hasDepth(roots)) roots = sections.filter(section => !section.startsWith("### ")).flatMap(readSection);
  const branches = roots.filter(root => !isWorking(root));
  roots = withoutGuidance(hasDepth(branches) ? branches : roots);
  if (!hasDepth(roots)) return null;

  roots = roots.map(({ label, children }) => ({ label, children: splitFlows(children) }));

  const nodes: DecisionTree["nodes"] = [];
  const add = ({ label, children }: Branch, parentId: string | null) => {
    const id = String(nodes.length + 1);
    nodes.push({ id, label, parentId });
    for (const child of children) add(child, id);
  };
  for (const root of roots) add(root, null);
  return { nodes };
}
