import { CLOSING_COMMAND_RE, hasFinalAnswer } from "./answer";
import { figures, readCalculations, readNumber } from "./arithmetic";
import type { InterviewPlan, Stage } from "./plan";
import type { history } from "./store";

export type Events = Awaited<ReturnType<typeof history>>;

export const STAGE_BUDGET_MS: Record<Stage, number> = {
  clarify: 120_000,
  structure: 180_000,
  analysis: 480_000,
  maths: 300_000,
  brainstorm: 180_000,
  synthesis: 120_000,
};

export const LONG_SILENCE_MS = 15_000;
export const INTERRUPTION_MS = 1_000;

const FILLER_RE = /\b(um+|uh+|er+|ah+|basically|like|actually|you know|sort of|kind of|i mean)\b/gi;
const HYPOTHESIS_RE = /\b(my hypothesis|hypothesis is|i hypothesi[sz]e|i suspect|i believe the (?:main |key |root )?(?:cause|driver|issue|problem)|likely (?:caused by|driven by|due to)|could be (?:caused by|driven by|due to)|initial (?:view|hypothesis|take)|test whether)\b/i;
const EXPLICIT_REVISION_RE = /\b(revis(?:e|ing) (?:my |the )?hypothesis|chang(?:e|ing) (?:my |the )?hypothesis|updat(?:e|ing) (?:my |the )?hypothesis|new hypothesis)\b/i;
const PIVOT_RE = /\b(instead|pivot(?:ing)? to|rather than|disproves?|rules? out|shift(?:ing)? (?:my |the )?focus|now i think|contrary to)\b/i;
const SYNTHESIS_CUE_RE = /\b(in conclusion|to summari[sz]e|my recommendation is|to wrap up)\b/i;
const ANSWER_RE = /\b(recommend|recommendation|should|propose|conclude|conclusion|advise|go ahead|enter|not enter|invest|focus on|prioriti[sz]e|answer is)\b/i;
const REASONS_RE = /\b(because|since|driven by|due to|reasons?|first|second|evidence|shows that|given that|backed by|as seen|margin|cost|revenue|growth|%|percent)\b/i;
const NEXT_STEPS_RE = /\b(next step|next steps|risk|risks|mitigat|pilot|implement|timeline|short[- ]term|long[- ]term|near[- ]term|validate|further analys|follow[- ]up|monitor|roadmap|phase)\b/i;
const INTERROGATIVE_RE = /^(what|which|how|where|when|who|why|is|are|can|could|does|do)\b/i;

const STOP_WORDS = new Set([
  "the", "a", "an", "of", "in", "on", "for", "to", "and", "or", "by", "with", "our", "their",
  "side", "factor", "factors", "area", "areas", "bucket", "buckets", "driver", "drivers",
  "part", "parts", "issue", "issues", "first", "second", "third", "fourth", "fifth",
]);

const ORTHOGONAL_PAIRS: [string, string][] = [
  ["fixed", "variable"], ["internal", "external"], ["short", "long"], ["near", "long"],
  ["direct", "indirect"], ["new", "existing"], ["new", "repeat"], ["online", "offline"],
  ["domestic", "international"], ["upstream", "downstream"], ["inbound", "outbound"],
  ["organic", "inorganic"], ["capex", "opex"], ["supply", "demand"], ["price", "volume"],
];

const SYNONYM_PAIRS: [string, string][] = [
  ["revenue", "sale"], ["revenue", "turnover"], ["marketing", "advertising"],
  ["marketing", "promotion"], ["customer", "client"], ["competitor", "competition"],
  ["pricing", "price"],
];

const PARENT_CHILD_PAIRS: [string, string][] = [
  ["profit", "revenue"], ["profit", "cost"], ["profit", "margin"],
  ["revenue", "price"], ["revenue", "volume"],
];

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function normalizeToken(word: string): string {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean.length > 3 && clean.endsWith("s") && !clean.endsWith("ss")) return clean.slice(0, -1);
  return clean;
}

function headTokens(label: string): string[] {
  const head = label
    .split(/[:(]|,\s*(?:driven by|split into|broken into|including|such as|specifically|namely|via)\b/i)[0]
    .trim();
  return head
    .split(/\s+/)
    .map(normalizeToken)
    .filter(token => token.length >= 3 && !STOP_WORDS.has(token));
}

function isOrthogonal(a: string[], b: string[]): boolean {
  return ORTHOGONAL_PAIRS.some(([left, right]) =>
    (a.includes(left) && b.includes(right)) || (a.includes(right) && b.includes(left)),
  );
}

function detectMeceOverlaps(buckets: string[]): string[] {
  const flags: string[] = [];
  const tokenSets = buckets.map(bucket => ({
    label: bucket.split(/[:(]/)[0].trim().slice(0, 48),
    tokens: headTokens(bucket),
  }));

  for (let i = 0; i < tokenSets.length; i++) {
    for (let j = i + 1; j < tokenSets.length; j++) {
      const a = tokenSets[i];
      const b = tokenSets[j];
      if (!a.tokens.length || !b.tokens.length) continue;
      if (isOrthogonal(a.tokens, b.tokens)) continue;

      const parentChild = PARENT_CHILD_PAIRS.find(([parent, child]) =>
        (a.tokens.includes(parent) && b.tokens.includes(child)) ||
        (b.tokens.includes(parent) && a.tokens.includes(child)),
      );
      if (parentChild) {
        flags.push(`Overlap between "${a.label}" and "${b.label}" (parent and child at same level)`);
        continue;
      }

      const synonym = SYNONYM_PAIRS.find(([left, right]) =>
        (a.tokens.includes(left) && b.tokens.includes(right)) ||
        (b.tokens.includes(left) && a.tokens.includes(right)),
      );
      if (synonym) {
        flags.push(`Overlap between "${a.label}" and "${b.label}" (synonymous buckets)`);
        continue;
      }

      const shared = a.tokens.filter(token => b.tokens.includes(token));
      if (shared.length > 0) {
        const aSubset = a.tokens.every(token => b.tokens.includes(token));
        const bSubset = b.tokens.every(token => a.tokens.includes(token));
        flags.push(
          aSubset || bSubset
            ? `Overlap between "${a.label}" and "${b.label}" (nested bucket)`
            : `Overlap between "${a.label}" and "${b.label}" (shared term: ${shared[0]})`,
        );
      }
    }
  }
  return Array.from(new Set(flags));
}

function hasInlineSubBranches(text: string): boolean {
  return /(?:driven by|split into|broken(?: down)? into|including|such as|specifically|namely|via)\s+[^.!?\n]+(?:,|\band\b)/i.test(text) ||
    /\([^)]*(?:,|\band\b)[^)]*\)/.test(text);
}

function extractStructureFromText(text: string): { buckets: string[]; depth: number } {
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
  const bulletBuckets: string[] = [];
  let maxDepth = 0;

  for (const line of lines) {
    const match = line.match(/^(\s*)(?:(\d+(?:\.\d+)*)[.)]|([a-z])[.)]|([-*•]))\s+(.+)$/i);
    if (!match) continue;
    const indent = match[1].length;
    const numMarker = match[2];
    const letterMarker = match[3];
    const content = match[5].trim();
    let level = 1;
    if (numMarker && numMarker.includes(".")) {
      level = numMarker.split(".").length;
    } else if (indent >= 4) {
      level = 3;
    } else if (indent >= 2 || (letterMarker && bulletBuckets.length > 0)) {
      level = 2;
    }
    if (level === 1) bulletBuckets.push(content);
    const lineDepth = hasInlineSubBranches(content) ? level + 1 : level;
    maxDepth = Math.max(maxDepth, lineDepth);
  }
  if (bulletBuckets.length >= 2 || (lines.length >= 2 && bulletBuckets.length === 1)) {
    return { buckets: bulletBuckets, depth: maxDepth };
  }

  // Inline numbered list: "1) Revenue, driven by price and volume; 2) Costs..."
  const numbered = Array.from(text.matchAll(/(?:^|[\s;:])(\d+)[.)]\s+([^;\n]+?)(?=(?:\s+\d+[.)]\s+|[;\n]|$))/g))
    .map(match => match[2].trim())
    .filter(Boolean);
  if (numbered.length >= 2) {
    const depth = numbered.some(hasInlineSubBranches) ? 2 : 1;
    return { buckets: numbered, depth };
  }

  // Inline ordinal list: "First, ... Second, ... Third, ..."
  const ordinals = Array.from(
    text.matchAll(/\b(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|fourth(?:ly)?|fifth(?:ly)?)[,:]?\s+([^.!?\n]+)/gi),
  ).map(match => match[1].trim()).filter(Boolean);
  if (ordinals.length >= 2) {
    const depth = ordinals.some(hasInlineSubBranches) ? 2 : 1;
    return { buckets: ordinals, depth };
  }

  // Inline prose split: "split this into revenue, fixed costs, and variable costs"
  const cue = text.match(
    /\b(?:split|divide|break(?:\s+\w+)?\s+down|segment|structure|group|categori[sz]e|look at|focus on)\s+(?:[\w\s]{0,25}?\s+)?(?:into|by|across|around|:)\s+([^.!?\n]+)/i,
  );
  if (cue) {
    const items = cue[1]
      .split(/\s*,\s*|\s*;\s*|\s+\band\b\s+/i)
      .map(item => item.replace(/^(?:and|or)\s+/i, "").trim())
      .filter(item => item.length > 0);
    if (items.length >= 2) {
      const depth = items.some(hasInlineSubBranches) ? 2 : 1;
      return { buckets: items, depth };
    }
  }

  return { buckets: [], depth: 0 };
}

function analyzeStructure(structureTexts: string[]) {
  let bestBuckets: string[] = [];
  let maxDepth = 0;

  for (const text of structureTexts) {
    const extracted = extractStructureFromText(text);
    if (extracted.buckets.length > bestBuckets.length) {
      bestBuckets = extracted.buckets;
    }
    maxDepth = Math.max(maxDepth, extracted.depth);
  }

  return {
    buckets: bestBuckets.length,
    depth: maxDepth,
    meceOverlapFlags: detectMeceOverlaps(bestBuckets),
  };
}

function extractClarifyQuestions(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.includes("?")) {
    const parts = trimmed.split(/\?+/);
    return parts.slice(0, -1).map(part => part.trim()).filter(Boolean);
  }
  return INTERROGATIVE_RE.test(trimmed) ? [trimmed] : [];
}

function analyzeSynthesis(texts: string[]) {
  const combined = texts.join(" ").trim();
  const wordCount = countWords(combined);
  if (wordCount === 0) {
    return { wordCount: 0, hasAnswer: false, hasReasons: false, hasNextSteps: false, completeness: 0 };
  }
  const hasAnswer = ANSWER_RE.test(combined);
  const hasReasons = REASONS_RE.test(combined) && (wordCount >= 12 || /[,;]|\band\b/i.test(combined));
  const hasNextSteps = NEXT_STEPS_RE.test(combined);
  const completeness = Number((((hasAnswer ? 1 : 0) + (hasReasons ? 1 : 0) + (hasNextSteps ? 1 : 0)) / 3).toFixed(4));
  return { wordCount, hasAnswer, hasReasons, hasNextSteps, completeness };
}

export function metrics(events: Events, plan: InterviewPlan) {
  const stageMs = Object.fromEntries(plan.stages.map(stage => [stage, 0]));
  const hintsByStage = { ...stageMs };
  let stage: Stage = plan.stages[0];
  const reached = new Set<Stage>();
  const facts = new Set<string>();
  const exhibits = new Set<string>();
  const hints: Stage[] = [];
  const checks: { number: string; result: string; turn: number }[] = [];
  const start = events[0]?.timestamp ?? 0;
  let previous = start, longestGapMs = 0, responseMs = 0;
  let firstStructureMs: number | null = null;
  let candidateWords = 0, interviewerWords = 0, answers = 0, fillers = 0;
  let redirects = 0, questions = 0, relevantQuestions = 0, steps = 0, ended = false;
  let mathsAttempted = 0, mathsVerifiable = 0, mathsCorrect = 0, mathsResponseMs = 0;
  let hintsLevel1 = 0, hintsLevel2 = 0, hintsLevel3 = 0;
  let hypothesisStatements = 0, hypothesisRevisions = 0;
  let firstHypothesisTurn: number | null = null;
  let longSilences = 0, interruptions = 0;
  let prevRole: Events[number]["role"] | null = null;
  let prevInterviewerWords = 0;

  const structureTexts: string[] = [];
  const synthesisTexts: string[] = [];
  // The casebook's answer to a product estimate is one of many, so other figures aren't wrong.
  const keys = plan.track === "pm" ? [] : plan.keyNumbers.flatMap(key => readNumber(key) ?? []);
  const allTopics = plan.facts.flatMap(fact => fact.topics.map(topic => topic.toLowerCase()));

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const gap = Math.max(0, event.timestamp - previous);
    stageMs[stage] += gap;
    if (event.role === "candidate" && CLOSING_COMMAND_RE.test(event.text.trim())) {
      prevRole = "candidate";
    } else if (event.role === "candidate") {
      answers++;
      responseMs += gap;
      longestGapMs = Math.max(longestGapMs, gap);
      if (gap > LONG_SILENCE_MS) longSilences++;
      if (prevRole === "candidate" || (prevRole !== null && gap < INTERRUPTION_MS && prevInterviewerWords >= 8)) {
        interruptions++;
      }

      const text = event.text;
      candidateWords += countWords(text);
      fillers += text.match(FILLER_RE)?.length ?? 0;

      let nextReply: Extract<Events[number], { role: "interviewer" }>["reply"] | null = null;
      for (let j = i + 1; j < events.length; j++) {
        const candidateNext = events[j];
        if (candidateNext.role === "interviewer") {
          nextReply = candidateNext.reply;
          break;
        }
      }

      if (stage === "clarify") {
        const segments = extractClarifyQuestions(text);
        questions += segments.length;
        let turnRelevant = segments.filter(segment => {
          const lower = segment.toLowerCase();
          return allTopics.some(topic => lower.includes(topic));
        }).length;
        if (turnRelevant === 0 && segments.length > 0 && (nextReply?.revealedFactIds.length ?? 0) > 0) {
          turnRelevant = 1;
        }
        relevantQuestions += Math.min(segments.length, turnRelevant);
      }

      if (stage === "structure" || nextReply?.stage === "structure") {
        structureTexts.push(text);
      }

      if (stage === "synthesis" || nextReply?.done || SYNTHESIS_CUE_RE.test(text)) {
        synthesisTexts.push(text);
      }

      const explicitRevision = EXPLICIT_REVISION_RE.test(text);
      const isHypothesis = HYPOTHESIS_RE.test(text) && !explicitRevision;
      if (isHypothesis) {
        hypothesisStatements++;
        if (firstHypothesisTurn === null) firstHypothesisTurn = answers;
      }
      if (explicitRevision || (hypothesisStatements > 0 && !isHypothesis && PIVOT_RE.test(text)) ||
          (hypothesisStatements > 1 && PIVOT_RE.test(text))) {
        hypothesisRevisions++;
      }

      steps += text.match(/(?<=\d)%?\s*(?:[+*/×÷−-]|x|times|plus|minus|divided by|multiplied by)\s*[$₹]?\d/gi)?.length ?? 0;
      const calculations = readCalculations(text);
      const checked = calculations.filter(calculation => calculation.correct !== null);
      mathsAttempted += calculations.length;
      mathsVerifiable += checked.length;
      mathsCorrect += checked.filter(calculation => calculation.correct).length;
      if (stage === "maths" || calculations.length > 0) {
        mathsResponseMs += gap;
      }

      for (const figure of figures(text)) {
        const errors = keys.filter(key => key.percent === figure.percent)
          .map(key => Math.abs(figure.value - key.value) / (Math.abs(key.value) || Number.MIN_VALUE));
        // With nothing to compare against, a figure is neither right nor wrong.
        if (!errors.length) continue;
        const error = Math.min(...errors);
        checks.push({
          number: figure.token,
          turn: answers,
          result: error === 0 ? "exact" : error <= 0.05 ? "within 5%" : "wrong",
        });
      }
      prevRole = "candidate";
    } else {
      const line = event.role === "start" ? plan.prompt : event.reply.say;
      const words = countWords(line);
      interviewerWords += words;
      prevInterviewerWords = words;
      prevRole = event.role;
      if (event.role === "interviewer") {
        const reply = event.reply;
        reply.revealedFactIds.forEach(id => facts.add(id));
        reply.exhibitIds.forEach(id => exhibits.add(id));
        if (reply.hint) {
          hints.push(reply.stage);
          hintsByStage[reply.stage]++;
          const level = reply.hintLevel ? { nudge: 1, pointer: 2, partial: 3 }[reply.hintLevel] :
            hintsByStage[reply.stage] +
              (reply.revealedFactIds.length > 0 || reply.exhibitIds.length > 0 ? 1 : 0);
          if (level <= 1) hintsLevel1++;
          else if (level === 2) hintsLevel2++;
          else hintsLevel3++;
        }
        if (stage === reply.stage && !reply.hint && !reply.done &&
            !reply.revealedFactIds.length && !reply.exhibitIds.length && line.includes("?")) redirects++;
        if (reply.stage === "structure" && firstStructureMs === null) {
          firstStructureMs = previous - start;
        }
        stage = reply.stage;
        ended = reply.done;
      }
    }
    reached.add(stage);
    previous = event.timestamp;
  }

  const candidateShare = candidateWords / (candidateWords + interviewerWords || 1);
  const budgetEntry = (name: Stage) => {
    const actualMs = stageMs[name];
    const budgetMs = STAGE_BUDGET_MS[name];
    return {
      actualMs,
      budgetMs,
      ratio: Number((actualMs / budgetMs).toFixed(4)),
      overBudgetMs: Math.max(0, actualMs - budgetMs),
    };
  };
  const stageVsBudget = Object.fromEntries(plan.stages.map(name => [name, budgetEntry(name)]));

  return {
    totalMs: previous - start,
    stageMs,
    stageVsBudget,
    firstStructureMs,
    longestGapMs,
    candidateWords,
    interviewerWords,
    candidateShare,
    talkRatio: candidateShare,
    wpm: responseMs ? Math.round(candidateWords * 60_000 / responseMs) : null,
    fillers,
    fillersPerMin: responseMs ? Number((fillers * 60_000 / responseMs).toFixed(2)) : null,
    averageWords: answers ? candidateWords / answers : 0,
    redirects,
    questions,
    clarifying: {
      count: questions,
      relevantCount: relevantQuestions,
      relevanceRate: questions ? Number((relevantQuestions / questions).toFixed(4)) : null,
    },
    facts: facts.size,
    available: plan.facts.length,
    factUnlockRate: plan.facts.length ? Number((facts.size / plan.facts.length).toFixed(4)) : null,
    exhibits: exhibits.size,
    hints,
    hintsByLevel: {
      level1: hintsLevel1,
      level2: hintsLevel2,
      level3: hintsLevel3,
      total: hints.length,
      byStage: hintsByStage,
    },
    stages: reached.size,
    totalStages: plan.stages.length,
    ended,
    completed: ended && hasFinalAnswer(events, plan),
    checks,
    steps,
    structure: analyzeStructure(structureTexts),
    maths: {
      attempted: mathsAttempted,
      verifiable: mathsVerifiable,
      correct: mathsCorrect,
      accuracy: mathsVerifiable ? Number((mathsCorrect / mathsVerifiable).toFixed(4)) : null,
      avgMsPerOperation: mathsAttempted ? Math.round(mathsResponseMs / mathsAttempted) : null,
    },
    hypotheses: {
      statements: hypothesisStatements,
      revisions: hypothesisRevisions,
      firstTurn: firstHypothesisTurn,
    },
    synthesis: analyzeSynthesis(synthesisTexts),
    pacing: {
      longSilences,
      interruptions,
      longSilenceThresholdMs: LONG_SILENCE_MS,
    },
  };
}
