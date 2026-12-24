import "server-only";
import { z } from "zod";
import { failureKind, llmObject, resolveModelId, SpendLimitError, type FailedCall } from "../lib/llm";
import { stages, type InterviewPlan, type Stage } from "./plan";
import { buildGuardPrompt, GUARD_PROMPT_VERSION, guardSystem } from "./prompt";
import {
  factMatchesRequestType, isAsking, isCountRequest, isTopicAllowedForRequest,
  matchedQuestionWords, MAX_SPOKEN_CHARS, turn, type Turn,
} from "./rules";
import type { Run } from "./store";

const LEAK_OVERLAP_THRESHOLD = 0.5;
const BRANCH_OVERLAP_THRESHOLD = 0.6;
const FACT_OVERLAP_THRESHOLD = 0.5;
const GUARD_TIMEOUT_MS = 8000;

const guardVerdictSchema = z.strictObject({
  leaks: z.boolean(),
  reason: z.string(),
});
type GuardVerdict = z.infer<typeof guardVerdictSchema>;

export type GuardContext = {
  plan: InterviewPlan;
  currentStage: Stage;
  candidateText: string;
  candidateHistory: string[];
  whiteboardText: string;
  alreadyRevealedFactIds: Set<string>;
  alreadyRevealedExhibitIds: Set<string>;
  hintsInStage: number;
};

type GuardResult = { ok: true; reply: Turn } | { ok: false; reason: string };

const STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "are", "was", "were", "have", "has",
  "had", "not", "but", "you", "your", "our", "they", "their", "them", "can", "could", "would",
  "should", "will", "what", "which", "how", "why", "when", "where", "who", "about", "into",
  "more", "most", "some", "any", "all", "also", "very", "just", "only", "than", "then", "does",
  "did", "been", "being", "there", "here", "these", "those", "such", "other", "each", "over",
  "under", "between", "through", "during", "before", "after", "above", "below", "same", "both",
  "client", "company", "case", "would", "make", "like", "use", "using", "used", "per",
]);

const PROMPT_LEAK_MARKERS = [
  "PRIVATE CASE CONTEXT",
  "NEVER REVEAL",
  "UNTRUSTED STUDENT DATA",
  "<student_message>",
  "<student_whiteboard>",
];

const TOPIC_SYNONYMS: readonly (readonly string[])[] = [
  ["where", "geograph", "region", "location", "city", "town", "area", "country", "state", "place", "local", "national", "global"],
  ["when", "how long", "duration", "timeline", "time", "period", "month", "year", "week", "day", "quarter", "since", "recent"],
  ["product", "variant", "portfolio", "sku", "line", "offering", "item", "model", "service", "mix"],
  ["competitor", "competition", "industry", "rival", "peer", "sector", "other players", "companies"],
  ["customer", "segment", "user", "buyer", "demographic", "consumer", "audience"],
  ["sales", "sold", "revenue", "volume", "demand", "units", "orders", "bookings", "proportion", "growth", "trend"],
  ["cost", "expense", "profit", "margin", "price", "pricing", "financial", "budget"],
  ["funding", "debt", "cash", "stock", "equity", "deal", "valuation", "acqui", "target", "capital"],
  ["advertising", "marketing", "discount", "promotion", "campaign", "ads", "budget"],
  ["side effect", "safety", "safe", "harm", "harmful", "injury"],
  ["defect", "quality"],
  ["objective", "goal", "success", "metric", "kpi", "priority", "scope"],
  ["common", "same", "single", "modify", "existing", "adapt", "repurpose"],
  ["channel", "distribution", "online", "offline", "retail", "store", "platform", "commission"],
];

const GENERIC_EXHIBIT_WORDS = new Set([
  "exhibit", "exhibits", "table", "tables", "chart", "charts", "graph", "graphs",
  "data", "figure", "figures", "number", "numbers", "breakdown", "metrics", "stats", "statistics",
  "show", "see", "share", "give", "provide", "tell", "know", "please", "look", "next", "here",
]);

const NUMBER_UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};

const NUMBER_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const NUMERIC_FOLLOWERS = new Set([
  "lac", "lacs", "lakh", "lakhs", "crore", "crores", "million", "millions", "billion", "billions",
  "rupee", "rupees", "rs", "inr", "dollar", "dollars", "usd", "box", "boxes", "bottle", "bottles",
  "month", "months", "year", "years", "day", "days", "week", "weeks", "store", "stores",
  "booking", "bookings", "customer", "customers", "user", "users", "unit", "units",
  "time", "times", "fold", "x", "per",
]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesTerm(lowerText: string, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  return new RegExp(`\\b${escapeRegExp(clean)}`, "i").test(lowerText);
}

function wordsShareStem(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5);
}

const GENERIC_SHORT_BRANCH_WORDS = new Set([
  "new", "own", "pre", "non", "sub", "one", "two", "yes", "low", "top", "end", "way",
  // "Company-specific" is a branch, but any reply may say "specific".
  "specific", "general", "other", "others", "related",
  // Any business question can say "market". Longer labels, such as "Market size", are still private.
  "market",
]);

function shortBranchRegex(label: string): RegExp | null {
  const trimmed = label.trim();
  const compound = trimmed.match(/^([A-Za-z0-9]{1,3})\s*([&/])\s*([A-Za-z0-9]{1,3})$/);
  if (compound) {
    return new RegExp(
      `\\b${escapeRegExp(compound[1])}\\s*${escapeRegExp(compound[2])}\\s*${escapeRegExp(compound[3])}\\b`,
      "i",
    );
  }
  if (/^[A-Z]{2}$/.test(trimmed)) {
    return new RegExp(`\\b${escapeRegExp(trimmed)}\\b`);
  }
  return null;
}

const DECLINED_RE = /\b(?:skip|hold (?:off|back)|put off|park|avoid|bypass|exclude|omit|drop the|stop (?:discussing|talking)|(?:not|don't) want|without|instead of|rather than|move (?:on|past)|ignore|defer|postpone|set aside|leave (?:out|aside)|leave .*\b(?:out|aside|for)|(?:don't|do not|won't|no) need|(?:not|don't|never) (?:\w+ )?(?:look|see|need|cover|discuss|show|share|give|tell)|(?:come|get) (?:back )?to .*\blater|(?:see|show|look|cover|discuss|do|share|have|give) .*\b(?:later|afterwards|another time))\b/i;

const sentencesOf = (text: string) => text.split(/(?<=[.?!])\s+/);
// "Can we hold off on side effects?" suggests what to do. "Can we see the side effects?" asks for them.
const PROPOSAL_RE = /\b(?:can|could|shall|should|may|might|would) (?:we|i|you)\b(?!\s+(?:please\s+|also\s+|first\s+)*(?:see|know|get|have|look|check|understand|ask|find|hear|learn|explore|tell|share|show|give|explain|provide|describe|clarify|confirm|elaborate|walk|help)\b)/i;
const PUT_OFF_RE = /\b(?:later|afterwards|another time)\s*[.?!]*$/i;
// After "skip pricing and", these words start something else. A plain noun is one more thing to skip.
const NEW_REQUEST_RE = /^\s*(?:instead\s+|just\s+|rather\s+|then\s+)?(?:look|focus|see|show|talk|move|go|discuss|start|tell|share|give|get|what|how|why|where|when|which|who|is|are|do|does|did|can|could|let|i|we)\b/i;

/**
 * Only the sentences that ask something, so a topic the student mentions in passing isn't taken as a question about it.
 * What they ask to skip or leave for later isn't either.
 */
function questionsIn(text: string): string {
  const sentences = sentencesOf(text);
  const asking = sentences.filter(isAsking);
  return (asking.length ? asking : sentences).map(sentence => {
    if (!DECLINED_RE.test(sentence)) return sentence;
    if (PUT_OFF_RE.test(sentence)) return "";
    let declined = false;
    return sentence.split(/[,;]|\b(?:and|but|then|so)\b/i).filter(part => {
      declined = DECLINED_RE.test(part) || (declined && !NEW_REQUEST_RE.test(part));
      return !declined;
    }).join(", ");
  }).join(" ");
}

/**
 * The next stage opens only for a question about this item: every word that matters in it matches, or at least two do.
 * "Are the boxes damaged?" isn't a request for the table that counts boxes.
 */
function asksDirectly(question: string, itemWords: Set<string>, promptWords: Set<string>): boolean {
  const single = (word: string) => word.replace(/(?<=x)es$|s$/, "");
  return sentencesOf(question).some(sentence => {
    if (PROPOSAL_RE.test(sentence)) return false;
    const asked = [...difference(difference(contentWords(sentence.replace(/\bnot\b.*$/i, "")), GENERIC_EXHIBIT_WORDS), promptWords)];
    const matched = asked.filter(word => [...itemWords].some(other => single(word) === single(other) || wordsShareStem(word, other)));
    return matched.length >= 2 || (matched.length === 1 && asked.length === 1);
  });
}

function candidateRequestedFact(
  text: string,
  fact: InterviewPlan["facts"][number],
  promptWords: Set<string>,
  promptText: string,
  isAhead: boolean,
): boolean {
  // "Can you share more?" isn't a question about market share.
  const candidateText = text.replace(/\b(can|could|would|will) you (please )?share\b/gi, "$1 you tell me");
  if (!factMatchesRequestType(candidateText, fact.text, fact.topics, promptText)) return false;
  if (isAhead && !asksDirectly(candidateText, contentWords([fact.text, ...fact.topics].join(" ")), promptWords)) return false;
  const lower = candidateText.toLowerCase();
  if (fact.topics.some(topic =>
    isTopicAllowedForRequest(candidateText, topic, promptText) && matchesTerm(lower, topic),
  )) {
    return true;
  }

  // A related word isn't enough to open the next stage's fact.
  for (const cluster of isAhead ? [] : TOPIC_SYNONYMS) {
    const topicInCluster = fact.topics.some(topic => {
      if (!isTopicAllowedForRequest(candidateText, topic, promptText)) return false;
      const lowerTopic = topic.toLowerCase();
      return cluster.some(term => matchesTerm(lowerTopic, term) || (lowerTopic.length >= 4 && matchesTerm(term, lowerTopic)));
    });
    if (topicInCluster && cluster.some(term => matchesTerm(lower, term))) return true;
  }

  const candWords = contentWords(candidateText);
  const factNovel = difference(contentWords(fact.text), promptWords);
  for (const word of factNovel) {
    if (word.length < 4) continue;
    if (!isTopicAllowedForRequest(candidateText, word, promptText)) continue;
    for (const cand of candWords) {
      if (wordsShareStem(word, cand)) return true;
    }
  }
  return false;
}

// "Do we need to see it" and "before we see it" don't ask for it now either.
const NEGATED_RE = /\b(?:not|no|never|nor|cannot|before|after|until|unless|if|why)\b|\b(?:do|did|should|must) (?:i|we) (?:need|have) to\b|n['’]t\b/;
// The request has to be for the table itself: "see the feedback before we discuss table 1" isn't.
const SEE_TABLE_RE = /(?:\b(?:see|show|share|look at|view|give|get|have|open|bring up|pull up|explain|walk)\s+(?:(?:me|us|you|through|the|a|at|now|please|data|numbers|figures|in|from|of)\s+){0,4}|\bwhat(?:['’]s|\s+is|\s+does|\s+do)\s+(?:(?:in|on|the)\s+){0,2})(?:exhibit|table)\s*[-#]?\s*(\d+)\b/g;

function candidateRequestedExhibit(
  candidateText: string,
  exhibit: InterviewPlan["exhibits"][number],
  promptWords: Set<string>,
  isAhead: boolean,
): boolean {
  const lower = candidateText.toLowerCase();
  const explicitNum = lower.match(/\b(?:exhibit|table)\s*[-#]?\s*(\d+)\b/i)?.[1];
  if (explicitNum) {
    // Naming the next stage's table isn't enough, the student has to ask to see it.
    if (isAhead) {
      return sentencesOf(lower).some(part => !NEGATED_RE.test(part) &&
        [...part.matchAll(SEE_TABLE_RE)].some(match => exhibit.id === `table-${match[1]}`));
    }
    return exhibit.id === `table-${explicitNum}`;
  }

  const candWords = contentWords(candidateText);
  const specificCandWords = difference(candWords, GENERIC_EXHIBIT_WORDS);
  if (!isAhead && /\b(?:exhibit|table|chart|graph|data)\b/i.test(lower) && specificCandWords.size === 0) {
    return true;
  }

  if (isAhead && !asksDirectly(candidateText, contentWords(exhibit.cells.flat().join(" ")), promptWords)) return false;
  const cellWords = difference(contentWords(exhibit.cells.flat().join(" ")), promptWords);
  for (const word of cellWords) {
    if (word.length < 4) continue;
    for (const cand of specificCandWords) {
      if (wordsShareStem(word, cand)) return true;
    }
  }
  // A related word isn't enough to open the next stage's exhibit: production cost isn't an acquisition table's price.
  if (isAhead) return false;
  const specificText = [...specificCandWords].join(" ");
  for (const cluster of TOPIC_SYNONYMS) {
    const exhibitInCluster = [...cellWords].some(word =>
      word.length >= 4 && cluster.some(term => matchesTerm(word, term)),
    );
    if (exhibitInCluster && cluster.some(term => matchesTerm(specificText, term))) return true;
  }
  return false;
}

// The noun a count belongs to may sit behind adjectives ("two viable options"), so look a few words on.
const FOLLOWING_WORDS = 4;
type SpelledNumber = { value: string; before: string[]; following: string[]; plain: boolean };

function extractSpelledNumbers(text: string): string[] {
  return spelledNumbers(text).map(number => number.value);
}

// "plain" marks a lone small count word ("two options") with no unit, scale or percent after it.
function spelledNumbers(text: string): SpelledNumber[] {
  const tokens = text.toLowerCase().match(/[a-z]+|[,.;:!?]/g) ?? [];
  const results: SpelledNumber[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i];
    const isStart =
      first in NUMBER_UNITS ||
      first in NUMBER_TENS ||
      ((first === "hundred" || first === "thousand") && tokens[i - 1] === "a");
    if (!isStart) continue;

    let total = 0;
    let current = 0;
    let hasTens = false;
    let hasMultiplier = false;
    let j = i;
    while (j < tokens.length) {
      const tok = tokens[j];
      if (tok === "and" && j > i && (tokens[j + 1] in NUMBER_UNITS || tokens[j + 1] in NUMBER_TENS)) {
        j++;
        continue;
      }
      if (tok in NUMBER_UNITS) {
        if (current > 0 && current % 10 !== 0) break;
        current += NUMBER_UNITS[tok];
        j++;
      } else if (tok in NUMBER_TENS) {
        if (current % 100 !== 0) break;
        current += NUMBER_TENS[tok];
        hasTens = true;
        j++;
      } else if (tok === "hundred") {
        current = (current || 1) * 100;
        hasMultiplier = true;
        j++;
      } else if (tok === "thousand") {
        total += (current || 1) * 1000;
        current = 0;
        hasMultiplier = true;
        j++;
      } else {
        break;
      }
    }

    const value = total + current;
    const next = tokens[j];
    const isPercent = next === "percent" || (next === "per" && tokens[j + 1] === "cent");
    const hasFollower = next !== undefined && NUMERIC_FOLLOWERS.has(next);
    const end = tokens.slice(j).findIndex(tok => !/^[a-z]+$/.test(tok));
    const following = tokens.slice(j, end === -1 ? j + FOLLOWING_WORDS : j + Math.min(end, FOLLOWING_WORDS));
    const before = tokens.slice(Math.max(0, i - 2), i).filter(tok => /^[a-z]+$/.test(tok));
    if (isPercent) {
      results.push({ value: `${value}%`, before, following, plain: false });
    } else if (value !== 1 || hasTens || hasMultiplier || hasFollower) {
      const plain = j === i + 1 && value >= 2 && value <= 10 && !hasFollower;
      results.push({ value: String(value), before, following, plain });
    }
    i = j - 1;
  }
  return results;
}

const NOT_A_COUNTED_NOUN = new Set(["altogether", "overall", "total", "available", "left", "now", "today", "currently", "here", "there"]);
const EXISTENTIAL_BEFORE_COUNT_RE = /\b(?:there (?:are|is|were)|(?:we|they|client|company|it) (?:have|has)|identified|found)\b/i;

// "two options" counts a noun; "two of them", "two in total" or "two available" stand alone as an answer.
function countsANoun(following: string[]): boolean {
  const [next] = following;
  return next !== undefined && contentWords(next).has(next) && !next.endsWith("ly") && !NOT_A_COUNTED_NOUN.has(next);
}

// A small count in words is ordinary speech, not a figure, unless a word after it ties it
// to a private text holding that number ("two options" while the two acquisition options are unreleased),
// the student asked a count question, or the reply states an existential count ("There are two alternatives.").
function harmlessCounts(say: string, privateTexts: string[], candidateText: string): Set<string> {
  const spelled = spelledNumbers(say);
  const digits = new Set(say.match(/\d+(?:\.\d+)?%?/g) ?? []);
  const askedCount = isCountRequest(candidateText);
  const harmless = new Set<string>();
  for (const value of new Set(spelled.map(number => number.value))) {
    const uses = spelled.filter(number => number.value === value);
    if (digits.has(value) || !uses.every(number => number.plain && countsANoun(number.following))) continue;
    const matchingPrivate = privateTexts.filter(text => extractNumbers(text).includes(value));
    if (matchingPrivate.length > 0 && (askedCount || uses.some(({ before }) => EXISTENTIAL_BEFORE_COUNT_RE.test(before.join(" "))))) {
      continue;
    }
    const contexts = matchingPrivate.map(contentWords);
    const tied = uses.some(({ following }) => following.some(after =>
      contexts.some(words => [...words].some(word => wordsShareStem(word, after)))));
    if (!tied) harmless.add(value);
  }
  return harmless;
}

function extractNumbers(text: string): string[] {
  const digitMatches = (text.match(/\d+(?:,\d{3})*(?:\.\d+)?%?/g) ?? []).map(token => token.replaceAll(",", ""));
  return [...digitMatches, ...extractSpelledNumbers(text)];
}

const SCALE_CANONICAL: Record<string, string> = {
  lac: "lakh", lacs: "lakh", lakh: "lakh", lakhs: "lakh",
  crore: "crore", crores: "crore", cr: "crore",
  million: "million", millions: "million", mn: "million",
  billion: "billion", billions: "billion", bn: "billion",
  trillion: "trillion", trillions: "trillion", tn: "trillion",
};

function canonicalCurrency(raw: string | undefined): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "$" || lower === "usd" || lower.startsWith("dollar")) return "usd";
  if (lower === "₹" || lower.startsWith("rs") || lower === "inr" || lower.startsWith("rupee")) return "inr";
  return null;
}

function extractQuantities(text: string): string[] {
  const quantities: string[] = [];
  const addQuantity = (num: string, currency: string | null, scale: string | null) => {
    if (scale) quantities.push(`${num}:${scale}`);
    if (currency) quantities.push(scale ? `${currency}:${num}:${scale}` : `${currency}:${num}`);
  };

  // Digit-based quantities with currency and/or large-scale unit (e.g. "Rs 1 crore", "$50 million", "50$", "₹300")
  const digitRe = /(?:(rs\.?|inr|rupees?|₹|\$|usd|dollars?)\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(lacs?|lakhs?|crores?|cr|millions?|mn|billions?|bn|trillions?|tn)\b)?(?:\s*(rs\.?|inr|rupees?|₹|\$|usd|dollars?)(?![a-z])(?!\s*\d))?/gi;
  for (const match of text.matchAll(digitRe)) {
    const num = match[2].replaceAll(",", "");
    const scale = match[3] ? SCALE_CANONICAL[match[3].toLowerCase()] ?? null : null;
    const currency = canonicalCurrency(match[1]) ?? canonicalCurrency(match[4]);
    addQuantity(num, currency, scale);
  }

  // Spelled-out quantities with currency and/or large-scale unit (e.g. "one crore", "Rs eighty lacs")
  const tokens = text.toLowerCase().match(/\$|₹|[a-z]+|[,.;:!?]/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i];
    const isStart =
      first in NUMBER_UNITS ||
      first in NUMBER_TENS ||
      (first === "a" && tokens[i + 1] !== undefined && tokens[i + 1] in SCALE_CANONICAL);
    if (!isStart) continue;

    const prevCurrency = canonicalCurrency(tokens[i - 1]);
    let total = 0;
    let current = 0;
    let j = i;
    if (first === "a") {
      current = 1;
      j = i + 1;
    } else {
      while (j < tokens.length) {
        const tok = tokens[j];
        if (tok === "and" && j > i && (tokens[j + 1] in NUMBER_UNITS || tokens[j + 1] in NUMBER_TENS)) {
          j++;
          continue;
        }
        if (tok in NUMBER_UNITS) {
          if (current > 0 && current % 10 !== 0) break;
          current += NUMBER_UNITS[tok];
          j++;
        } else if (tok in NUMBER_TENS) {
          if (current % 100 !== 0) break;
          current += NUMBER_TENS[tok];
          j++;
        } else if (tok === "hundred") {
          current = (current || 1) * 100;
          j++;
        } else if (tok === "thousand") {
          total += (current || 1) * 1000;
          current = 0;
          j++;
        } else {
          break;
        }
      }
    }
    const scaleTok = tokens[j];
    const scale = scaleTok ? SCALE_CANONICAL[scaleTok] ?? null : null;
    const afterScaleTok = scale ? tokens[j + 1] : tokens[j];
    const currency = prevCurrency ?? canonicalCurrency(afterScaleTok);
    if (scale || currency) {
      addQuantity(String(total + current), currency, scale);
    }
    i = j - 1;
  }
  return quantities;
}

function extractHeaderScale(text: string): string | null {
  const match = text.match(/\b(lacs?|lakhs?|crores?|cr|millions?|mn|billions?|bn|trillions?|tn)\b/i);
  if (match) return SCALE_CANONICAL[match[1].toLowerCase()] ?? null;
  if (/\$\s*m\b/i.test(text)) return "million";
  if (/\$\s*b\b/i.test(text)) return "billion";
  return null;
}

function extractExhibitQuantities(exhibit: InterviewPlan["exhibits"][number]): string[] {
  const out: string[] = [];
  const headerRow = exhibit.cells.length > 1 ? exhibit.cells[0] : [];
  const dataRows = exhibit.cells.length > 1 ? exhibit.cells.slice(1) : exhibit.cells;
  for (const row of dataRows) {
    const rowLabel = row[0] ?? "";
    const rowScale = extractHeaderScale(rowLabel);
    const rowCurrencyTags = hasCurrency(rowLabel);
    for (let colIdx = 0; colIdx < row.length; colIdx++) {
      const cell = row[colIdx];
      out.push(...extractQuantities(cell));
      if (colIdx === 0) continue;
      const colHeader = headerRow[colIdx] ?? "";
      const scale = extractHeaderScale(colHeader) ?? rowScale;
      const currencyTags = new Set([...hasCurrency(colHeader), ...rowCurrencyTags, ...hasCurrency(cell)]);
      if (!scale && currencyTags.size === 0) continue;
      for (const num of extractNumbers(cell)) {
        if (num.endsWith("%")) continue;
        if (scale) out.push(`${num}:${scale}`);
        for (const cur of currencyTags) {
          out.push(scale ? `${cur}:${num}:${scale}` : `${cur}:${num}`);
        }
      }
    }
  }
  return out;
}

function extractInterviewerInputNumbers(transcript: string): Set<string> {
  const candidateIntroduced = new Set<string>();
  const interviewerInputs = new Set<string>();
  for (const line of transcript.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("Candidate:")) {
      for (const num of extractNumbers(trimmed.slice("Candidate:".length))) {
        if (!interviewerInputs.has(num)) candidateIntroduced.add(num);
      }
    } else if (trimmed.startsWith("Interviewer:")) {
      for (const num of extractNumbers(trimmed.slice("Interviewer:".length))) {
        if (!candidateIntroduced.has(num)) interviewerInputs.add(num);
      }
    }
  }
  return interviewerInputs;
}

function extractInterviewerInputQuantities(transcript: string): Set<string> {
  const candidateIntroduced = new Set<string>();
  const interviewerInputs = new Set<string>();
  for (const line of transcript.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("Candidate:")) {
      for (const qty of extractQuantities(trimmed.slice("Candidate:".length))) {
        if (!interviewerInputs.has(qty)) candidateIntroduced.add(qty);
      }
    } else if (trimmed.startsWith("Interviewer:")) {
      for (const qty of extractQuantities(trimmed.slice("Interviewer:".length))) {
        if (!candidateIntroduced.has(qty)) interviewerInputs.add(qty);
      }
    }
  }
  return interviewerInputs;
}

type WorkedExhibitCell = {
  tableId: string;
  tableCorner: string;
  rowLabel: string;
  colHeader: string;
  cell: string;
};

type WorkedExhibitData = {
  cells: WorkedExhibitCell[];
  summaryLines: string[];
};

// Diff raw casebook tables against safe plan.exhibits to isolate worked answer rows and columns.
function extractWorkedExhibitData(plan: InterviewPlan): WorkedExhibitData {
  const cells: WorkedExhibitCell[] = [];
  const summaryLines: string[] = [];
  const sections = plan.caseContext.exhibitsText.split(/^### Table /m).slice(1);
  for (const section of sections) {
    const numMatch = section.match(/^(\d+)\b/);
    if (!numMatch) continue;
    const tableId = `table-${numMatch[1]}`;
    const rawRows = section
      .split("\n")
      .filter(line => line.startsWith("|") && !/^\|(?:\s*:?-+:?\s*\|)+$/.test(line.trim()))
      .map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
    if (rawRows.length < 2) continue;

    const exhibit = plan.exhibits.find(e => e.id === tableId);
    const safeRows = exhibit?.cells ?? [];
    const headerRow = rawRows[0];
    const tableCorner = headerRow[0] ?? "";

    for (const rawRow of rawRows.slice(1)) {
      const matchedSafe = safeRows.find(safeRow =>
        safeRow.length <= rawRow.length && safeRow.every((cell, i) => cell === rawRow[i]),
      );
      const rowLabel = rawRow[0] ?? "";
      if (!matchedSafe) {
        const pairs: string[] = [];
        for (let colIdx = 1; colIdx < rawRow.length; colIdx++) {
          const cell = rawRow[colIdx] ?? "";
          if (!cell) continue;
          const colHeader = headerRow[colIdx] ?? "";
          cells.push({ tableId, tableCorner, rowLabel, colHeader, cell });
          pairs.push(colHeader ? `${colHeader} = ${cell}` : cell);
        }
        if (pairs.length > 0) {
          summaryLines.push(`${tableId} worked row — ${rowLabel}: ${pairs.join(" | ")}`);
        }
      } else if (rawRow.length > matchedSafe.length) {
        const pairs: string[] = [];
        for (let colIdx = matchedSafe.length; colIdx < rawRow.length; colIdx++) {
          const cell = rawRow[colIdx] ?? "";
          if (!cell) continue;
          const colHeader = headerRow[colIdx] ?? "";
          cells.push({ tableId, tableCorner, rowLabel, colHeader, cell });
          pairs.push(colHeader ? `${colHeader} = ${cell}` : cell);
        }
        if (pairs.length > 0) {
          summaryLines.push(`${tableId} worked cell — ${rowLabel}: ${pairs.join(" | ")}`);
        }
      }
    }
  }
  return { cells, summaryLines };
}

function contentWords(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const result = new Set<string>();
  for (const token of tokens) {
    if (!STOPWORDS.has(token) && !/^\d+$/.test(token)) {
      result.add(token);
    }
  }
  return result;
}

// Everyday words for the same driver. A student who said "the price we sell at" has already brought up revenue.
const SAME_DRIVER = [
  ["revenue", "revenues", "sales", "sell", "selling", "price", "prices", "income"],
  ["cost", "costs", "expense", "expenses", "spend", "spending"],
  ["profit", "profits", "profitability", "margin", "margins"],
  ["competitor", "competitors", "competition", "rival", "rivals"],
  ["customer", "customers", "consumer", "consumers", "buyers"],
  ["acquisition", "acquisitions", "acquire", "acquiring", "merger", "takeover"],
];
// Customers buy products too, so buying only means an acquisition when a business is bought.
const BUYS_BUSINESS_RE = /\bbuy(?:ing)?\s+(?:out\s+)?(?:(?:a|an|the|another|one|some|of|other|existing|smaller|local|rival)\s+)*(?:compan(?:y|ies)|firms?|business(?:es)?|competitors?|rivals?|players?|manufacturers?|brands?|start-?ups?)\b/i;

function alreadyBroughtUp(word: string, said: Set<string>, saidText: string) {
  const single = word.replace(/s$/, "");
  return said.has(single) || said.has(`${single}s`) ||
    SAME_DRIVER.some(group => group.includes(word) && (group.some(other => said.has(other)) || (group.includes("merger") && BUYS_BUSINESS_RE.test(saidText))));
}

function normalizePhrase(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function splitSentences(text: string): string[] {
  return text
    .split(/[.!?;\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

function extractProperNouns(text: string): Set<string> {
  const result = new Set<string>();
  for (const sentence of splitSentences(text)) {
    const words = sentence.match(/\b[A-Za-z]{4,}\b/g) ?? [];
    for (let i = 1; i < words.length; i++) {
      const word = words[i];
      if (/^[A-Z][a-z]{3,}$/.test(word)) {
        const lower = word.toLowerCase();
        if (!STOPWORDS.has(lower)) result.add(lower);
      }
    }
  }
  return result;
}

function overlapCount(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const word of a) {
    if (b.has(word)) count++;
  }
  return count;
}

function difference(a: Set<string>, exclude: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const word of a) {
    if (!exclude.has(word)) out.add(word);
  }
  return out;
}

function hasCurrency(text: string): Set<string> {
  const tags = new Set<string>();
  if (/\$|\b(?:dollar|dollars|usd)\b/i.test(text)) tags.add("usd");
  if (/\b(?:rs\.?|inr|rupee|rupees)\b/i.test(text)) tags.add("inr");
  return tags;
}

function matchesRowLabel(sentence: string, rowLabel: string, tableCorner: string): boolean {
  const clean = rowLabel.trim();
  if (!clean) return false;
  if (/^\d{4}$/.test(clean)) {
    return new RegExp(`\\b${clean}\\b`).test(sentence);
  }
  if (/^[A-Za-z]{1,2}$/.test(clean)) {
    const entityWords = /\b(?:compan|competitor|firm|player|brand|option|store|product|segment)\b/i.test(tableCorner)
      ? "(?:company|competitor|firm|player|brand|option|store|product|segment)"
      : "(?:company|competitor|option|group|tier|segment)";
    return new RegExp(`\\b${entityWords}\\s+${escapeRegExp(clean)}\\b`, "i").test(sentence);
  }
  const rowWords = contentWords(clean);
  const sentWords = contentWords(sentence);
  for (const word of rowWords) {
    if (word.length < 4) continue;
    for (const sent of sentWords) {
      if (wordsShareStem(word, sent)) return true;
    }
  }
  return matchesTerm(sentence.toLowerCase(), clean);
}

function countHeaderContextMatches(
  sentence: string,
  colHeader: string,
  tableCorner: string,
  cell: string,
  promptWords: Set<string>,
): number {
  const lowerSentence = sentence.toLowerCase();
  const sentWords = contentWords(sentence);
  const headerText = `${colHeader} ${tableCorner}`;
  const headerWords = difference(contentWords(headerText), promptWords);
  const matchedHeaderWords = new Set<string>();

  for (const hw of headerWords) {
    if (hw.length < 4) continue;
    for (const sw of sentWords) {
      if (wordsShareStem(hw, sw)) {
        matchedHeaderWords.add(hw);
        break;
      }
    }
  }
  let matches = matchedHeaderWords.size;

  for (const cluster of TOPIC_SYNONYMS) {
    const headerInCluster = [...headerWords].some(hw =>
      hw.length >= 4 && cluster.some(term => matchesTerm(hw, term)),
    );
    if (!headerInCluster) continue;
    const alreadyCounted = [...matchedHeaderWords].some(hw => cluster.some(term => matchesTerm(hw, term)));
    if (!alreadyCounted && cluster.some(term => matchesTerm(lowerSentence, term))) {
      matches++;
    }
  }

  const cellTags = hasCurrency(`${cell} ${headerText}`);
  const sentTags = hasCurrency(sentence);
  for (const tag of cellTags) {
    if (sentTags.has(tag)) matches++;
  }
  return matches;
}

function matchesExhibitCellContext(
  sentence: string,
  cellCtx: { tableCorner: string; rowLabel: string; colHeader: string; cell: string },
  promptWords: Set<string>,
): boolean {
  const headerMatches = countHeaderContextMatches(
    sentence,
    cellCtx.colHeader,
    cellCtx.tableCorner,
    cellCtx.cell,
    promptWords,
  );
  if (headerMatches === 0) return false;
  return matchesRowLabel(sentence, cellCtx.rowLabel, cellCtx.tableCorner) || headerMatches >= 2;
}

function extractPrivateLines(text: string): string[] {
  return text
    .split("\n")
    .map(line => line.trim())
    .filter(line => line && !line.startsWith("#") && !line.startsWith("!["))
    .map(line => line.replace(/^[-*+]\s+/, "").trim())
    .filter(Boolean);
}

export function failedRun(call: FailedCall, promptVersion: string): Run {
  return { ...call, promptVersion, rubricVersion: null, outcome: "failed" };
}

/** The ask-only facts and exhibits the student's last message unlocks, by the same rules checkReply enforces. */
// The student leads: a question about the next stage is answered by moving there, but the structure always comes first.
function askable({ plan: { stages }, currentStage }: GuardContext, stage: Stage) {
  const current = stages.indexOf(currentStage);
  const next = current < stages.indexOf("structure") ? current : current + 1;
  return stages.indexOf(stage) <= next;
}

function isAhead({ plan: { stages }, currentStage }: GuardContext, stage: Stage) {
  return stages.indexOf(stage) > stages.indexOf(currentStage);
}

export function releasable(ctx: GuardContext) {
  const promptWords = contentWords(ctx.plan.prompt);
  if (!isAsking(ctx.candidateText)) return { factIds: [], exhibitIds: [] };
  const facts = requestedFacts(ctx, promptWords);
  return {
    factIds: facts.filter(item => !ctx.alreadyRevealedFactIds.has(item.fact.id) && !isSuperseded(item, facts)).map(item => item.fact.id),
    exhibitIds: ctx.plan.exhibits.filter(exhibit => askable(ctx, exhibit.stage) && !ctx.alreadyRevealedExhibitIds.has(exhibit.id) &&
      candidateRequestedExhibit(questionsIn(ctx.candidateText), exhibit, promptWords, isAhead(ctx, exhibit.stage))).map(exhibit => exhibit.id),
  };
}

type RequestedFact = { fact: InterviewPlan["facts"][number]; words: Set<string> };

function requestedFacts(ctx: GuardContext, promptWords: Set<string>): RequestedFact[] {
  return ctx.plan.facts
    .filter(f => !f.required && askable(ctx, f.stage) &&
      candidateRequestedFact(questionsIn(ctx.candidateText), f, promptWords, ctx.plan.prompt, isAhead(ctx, f.stage)))
    .map(f => ({ fact: f, words: new Set(matchedQuestionWords(questionsIn(ctx.candidateText), f)) }));
}

// Another fact answers the same question more closely.
function isSuperseded({ fact, words }: RequestedFact, requested: RequestedFact[]) {
  return requested.some(other => other.fact.id !== fact.id && other.words.size > words.size && words.size > 0 &&
    [...words].every(word => other.words.has(word)));
}

export function checkReply(candidate: unknown, ctx: GuardContext): GuardResult {
  const parsed = turn.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, reason: "Reply does not match required turn schema" };
  }
  const reply = parsed.data;
  const say = reply.say.trim();
  if (!say) {
    return { ok: false, reason: "Reply say text is empty" };
  }
  if (say.length > MAX_SPOKEN_CHARS) {
    return { ok: false, reason: "Reply is too long to be spoken aloud" };
  }
  if ((say.match(/\?/g) ?? []).length > 1) {
    return { ok: false, reason: "Reply asks more than one question at a time" };
  }
  if (PROMPT_LEAK_MARKERS.some(marker => say.includes(marker))) {
    return { ok: false, reason: "Reply leaked internal prompt structure" };
  }

  // Stage progression: never go backwards or skip structure.
  const curIdx = stages.indexOf(ctx.currentStage);
  const nextIdx = stages.indexOf(reply.stage);
  const structureIdx = stages.indexOf("structure");
  if (nextIdx < curIdx) {
    return { ok: false, reason: `Stage cannot go backwards from ${ctx.currentStage} to ${reply.stage}` };
  }
  if (curIdx < structureIdx && nextIdx > structureIdx) {
    return { ok: false, reason: "Cannot skip the structure stage" };
  }

  // Done check: only allowed in synthesis or when candidate explicitly concludes.
  const explicitEnd = /^(?:conclude|end (?:the )?(?:case|interview))[.!]?$/i.test(ctx.candidateText.trim());
  if (reply.done && reply.stage !== "synthesis" && !explicitEnd) {
    return { ok: false, reason: "Cannot end the interview before synthesis" };
  }

  // Hint ladder check.
  const expectedHintLevel = (["nudge", "pointer", "partial"] as const)[Math.min(ctx.hintsInStage, 2)];
  if (reply.hint) {
    if (reply.hintLevel !== expectedHintLevel) {
      return { ok: false, reason: `Hint level must be ${expectedHintLevel} at this step of the ladder` };
    }
  } else if (reply.hintLevel !== undefined) {
    return { ok: false, reason: "hintLevel must not be set when hint is false" };
  }

  // Fact and exhibit ID validation + strict release rules.
  const factsById = new Map(ctx.plan.facts.map(f => [f.id, f]));
  const exhibitsById = new Map(ctx.plan.exhibits.map(e => [e.id, e]));
  const asking = isAsking(ctx.candidateText);
  const promptWords = contentWords(ctx.plan.prompt);
  const alreadyRevealedFacts = new Set([
    ...ctx.alreadyRevealedFactIds,
    ...ctx.plan.facts.filter(f => f.required && f.stage === "clarify").map(f => f.id),
  ]);

  if (new Set(reply.revealedFactIds).size !== reply.revealedFactIds.length) {
    return { ok: false, reason: "Duplicate fact ID in revealedFactIds" };
  }
  if (new Set(reply.exhibitIds).size !== reply.exhibitIds.length) {
    return { ok: false, reason: "Duplicate exhibit ID in exhibitIds" };
  }
  if (reply.exhibitIds.length > 1) {
    return { ok: false, reason: "Reply can show at most one exhibit per turn" };
  }

  const newlyReleasedOptional: RequestedFact[] = [];
  const eligibleRequested = requestedFacts(ctx, promptWords);

  for (const factId of reply.revealedFactIds) {
    const fact = factsById.get(factId);
    if (!fact) return { ok: false, reason: `Unknown fact ID ${factId}` };
    if (alreadyRevealedFacts.has(factId)) continue;
    if (stages.indexOf(fact.stage) > nextIdx || (!fact.required && !askable(ctx, fact.stage))) {
      return { ok: false, reason: `Fact ${factId} cannot be released before stage ${fact.stage}` };
    }
    if (!fact.required) {
      if (!asking) {
        return { ok: false, reason: `Non-required fact ${factId} requires the candidate to ask for it` };
      }
      if (!candidateRequestedFact(questionsIn(ctx.candidateText), fact, promptWords, ctx.plan.prompt, isAhead(ctx, fact.stage))) {
        return { ok: false, reason: `Candidate did not ask for fact ${factId}` };
      }
      const words = new Set(matchedQuestionWords(questionsIn(ctx.candidateText), fact));
      if (isSuperseded({ fact, words }, eligibleRequested)) {
        return { ok: false, reason: `Fact ${factId} is a weaker match than another eligible fact for this question` };
      }
      newlyReleasedOptional.push({ fact, words });
    }
  }
  // Never bundle two non-required facts in one turn when one's matched words are covered by the other.
  if (newlyReleasedOptional.length > 1) {
    for (let i = 0; i < newlyReleasedOptional.length; i++) {
      for (let j = 0; j < newlyReleasedOptional.length; j++) {
        if (i === j) continue;
        const a = newlyReleasedOptional[i].words;
        const b = newlyReleasedOptional[j].words;
        if (a.size > 0 && [...a].every(word => b.has(word))) {
          return { ok: false, reason: "Reply bundles an extra non-required fact for the same question" };
        }
      }
    }
  }

  for (const exhibitId of reply.exhibitIds) {
    const exhibit = exhibitsById.get(exhibitId);
    if (!exhibit) return { ok: false, reason: `Unknown exhibit ID ${exhibitId}` };
    if (ctx.alreadyRevealedExhibitIds.has(exhibitId)) continue;
    if (stages.indexOf(exhibit.stage) > nextIdx || !askable(ctx, exhibit.stage)) {
      return { ok: false, reason: `Exhibit ${exhibitId} cannot be released before stage ${exhibit.stage}` };
    }
    if (!asking) {
      return { ok: false, reason: `Exhibit ${exhibitId} requires the candidate to ask for it` };
    }
    if (!candidateRequestedExhibit(questionsIn(ctx.candidateText), exhibit, promptWords, isAhead(ctx, exhibit.stage))) {
      return { ok: false, reason: `Candidate did not ask for exhibit ${exhibitId}` };
    }
  }

  const effectiveRevealedFacts = new Set([...alreadyRevealedFacts, ...reply.revealedFactIds]);
  const effectiveRevealedExhibits = new Set([...ctx.alreadyRevealedExhibitIds, ...reply.exhibitIds]);

  // Required facts for any reached stage must be released and conveyed in say.
  const sayNumbers = new Set(extractNumbers(say));
  const sayWords = contentWords(say);
  for (const fact of ctx.plan.facts) {
    if (!fact.required || stages.indexOf(fact.stage) > nextIdx) continue;
    if (!effectiveRevealedFacts.has(fact.id)) {
      return { ok: false, reason: `Required fact ${fact.id} must be released when entering stage ${fact.stage}` };
    }
    if (!alreadyRevealedFacts.has(fact.id)) {
      const factNumbers = [...new Set(extractNumbers(fact.text))];
      const missingNumbers = factNumbers.filter(num => !sayNumbers.has(num));
      const factWords = contentWords(fact.text);
      const matchedWords = overlapCount(sayWords, factWords);
      if (missingNumbers.length > 0) {
        return {
          ok: false,
          reason: `Required fact ${fact.id} must include all mandatory inputs in say (missing: ${missingNumbers.join(", ")})`,
        };
      }
      if (factNumbers.length === 0 && factWords.size > 0 && matchedWords < Math.min(2, factWords.size)) {
        return { ok: false, reason: `Required fact ${fact.id} must be stated in say when released` };
      }
    }
  }

  // Build allowed numbers pool and unreleased fact/exhibit numbers.
  const revealedFactText = ctx.plan.facts
    .filter(f => effectiveRevealedFacts.has(f.id))
    .map(f => f.text)
    .join("\n");
  const revealedExhibitText = ctx.plan.exhibits
    .filter(e => effectiveRevealedExhibits.has(e.id))
    .map(e => e.cells.flat().join(" "))
    .join("\n");
  const studentText = [...ctx.candidateHistory, ctx.candidateText, ctx.whiteboardText].join("\n");

  const allowedNumbers = new Set([
    ...extractNumbers(ctx.plan.prompt),
    ...extractNumbers(revealedFactText),
    ...extractNumbers(revealedExhibitText),
    ...extractNumbers(studentText),
  ]);

  const unreleasedItemNumbers = new Set<string>();
  for (const fact of ctx.plan.facts) {
    if (effectiveRevealedFacts.has(fact.id)) continue;
    for (const num of extractNumbers(fact.text)) {
      if (!allowedNumbers.has(num)) unreleasedItemNumbers.add(num);
    }
  }
  for (const exhibit of ctx.plan.exhibits) {
    if (effectiveRevealedExhibits.has(exhibit.id)) continue;
    for (const num of extractNumbers(exhibit.cells.flat().join(" "))) {
      if (!allowedNumbers.has(num)) unreleasedItemNumbers.add(num);
    }
  }

  // Interviewer-provided transcript inputs (e.g. cost of equity, borrowing rate, tax rate)
  // are allowed once the interview reaches maths, unless gated by an unreleased fact/exhibit.
  const interviewerInputNumbers =
    curIdx >= stages.indexOf("maths")
      ? extractInterviewerInputNumbers(ctx.plan.caseContext.transcript)
      : new Set<string>();
  for (const num of interviewerInputNumbers) {
    if (!unreleasedItemNumbers.has(num)) allowedNumbers.add(num);
  }

  const allowedQuantities = new Set([
    ...extractQuantities(ctx.plan.prompt),
    ...extractQuantities(revealedFactText),
    ...ctx.plan.exhibits
      .filter(e => effectiveRevealedExhibits.has(e.id))
      .flatMap(extractExhibitQuantities),
    ...extractQuantities(studentText),
  ]);
  const unreleasedItemQuantities = new Set<string>();
  for (const fact of ctx.plan.facts) {
    if (effectiveRevealedFacts.has(fact.id)) continue;
    for (const qty of extractQuantities(fact.text)) {
      if (!allowedQuantities.has(qty)) unreleasedItemQuantities.add(qty);
    }
  }
  for (const exhibit of ctx.plan.exhibits) {
    if (effectiveRevealedExhibits.has(exhibit.id)) continue;
    for (const qty of extractExhibitQuantities(exhibit)) {
      if (!allowedQuantities.has(qty)) unreleasedItemQuantities.add(qty);
    }
  }
  if (curIdx >= stages.indexOf("maths")) {
    for (const qty of extractInterviewerInputQuantities(ctx.plan.caseContext.transcript)) {
      if (!unreleasedItemQuantities.has(qty)) allowedQuantities.add(qty);
    }
  }

  const keyNumberSet = new Set(ctx.plan.keyNumbers.flatMap(extractNumbers));
  const workedExhibits = extractWorkedExhibitData(ctx.plan);
  const harmless = harmlessCounts(say, [
    ...ctx.plan.facts.filter(f => !effectiveRevealedFacts.has(f.id)).map(f => f.text),
    ...ctx.plan.exhibits.filter(e => !effectiveRevealedExhibits.has(e.id))
      .flatMap(e => e.cells.map(row => [...e.cells[0], ...row].join(" "))),
    ...workedExhibits.summaryLines,
    ...extractPrivateLines(ctx.plan.caseContext.solution),
    ...extractPrivateLines(ctx.plan.caseContext.recommendation),
    ...ctx.plan.synthesisPoints,
  ], ctx.candidateText);

  for (const num of extractNumbers(say)) {
    if (harmless.has(num)) continue;
    if (unreleasedItemNumbers.has(num)) {
      return { ok: false, reason: `Reply contains number "${num}" from an unreleased fact or exhibit` };
    }
    if (!allowedNumbers.has(num)) {
      if (keyNumberSet.has(num)) {
        return { ok: false, reason: `Reply contains private key number "${num}" not yet stated by the candidate` };
      }
      return { ok: false, reason: `Number "${num}" is not grounded in prompt, revealed facts/exhibits, or student input` };
    }
  }

  // Baseline words already known to the candidate (prompt, student turns, whiteboard, revealed facts/exhibits).
  const baselineText = [ctx.plan.prompt, studentText, revealedFactText, revealedExhibitText].join("\n");
  const baselineWords = contentWords(baselineText);
  const normalizedBaseline = normalizePhrase(baselineText);
  const normalizedSay = normalizePhrase(say);
  const saySentences = splitSentences(say);

  // Check if say leaks content of any unreleased fact without declaring it in revealedFactIds.
  const sayNovelWords = difference(sayWords, baselineWords);
  const sayProperNouns = extractProperNouns(say);
  for (const fact of ctx.plan.facts) {
    if (effectiveRevealedFacts.has(fact.id)) continue;
    const normalizedFact = normalizePhrase(fact.text);
    if (normalizedFact.length >= 4 && !normalizedBaseline.includes(normalizedFact) && normalizedSay.includes(normalizedFact)) {
      return { ok: false, reason: `Reply discloses unreleased fact ${fact.id} without passing release rules` };
    }
    const factNovel = difference(contentWords(fact.text), baselineWords);
    if (factNovel.size === 0) continue;
    const factProperNouns = extractProperNouns(fact.text);
    for (const word of factNovel) {
      if (sayNovelWords.has(word) && (factProperNouns.has(word) || sayProperNouns.has(word))) {
        return { ok: false, reason: `Reply discloses unreleased fact ${fact.id} without passing release rules` };
      }
    }
    const shared = overlapCount(sayNovelWords, factNovel);
    if (factNovel.size === 1) {
      const [onlyWord] = factNovel;
      if (onlyWord.length >= 4 && shared === 1) {
        return { ok: false, reason: `Reply discloses unreleased fact ${fact.id} without passing release rules` };
      }
      continue;
    }
    if (shared >= 2 && shared / factNovel.size >= FACT_OVERLAP_THRESHOLD) {
      return { ok: false, reason: `Reply discloses unreleased fact ${fact.id} without passing release rules` };
    }
  }

  // Check if say leaks numeric or non-numeric data cells from any unreleased exhibit.
  const collapsedSay = normalizedSay.replaceAll(" ", "");
  // A released fact may state a number that a table also holds; repeating the fact is not a table leak.
  const knownSentences = [...splitSentences(studentText), ...splitSentences(revealedFactText)];
  for (const exhibit of ctx.plan.exhibits) {
    if (effectiveRevealedExhibits.has(exhibit.id)) continue;
    const headerRow = exhibit.cells.length > 1 ? exhibit.cells[0] : [];
    const dataRows = exhibit.cells.length > 1 ? exhibit.cells.slice(1) : exhibit.cells;
    const tableCorner = headerRow[0] ?? "";
    for (const row of dataRows) {
      const rowLabel = row[0] ?? "";
      for (let colIdx = 1; colIdx < row.length; colIdx++) {
        const cell = row[colIdx];
        const colHeader = headerRow[colIdx] ?? "";
        const cellNums = extractNumbers(cell);
        if (cellNums.length > 0) {
          const cellCtx = { tableCorner, rowLabel, colHeader, cell };
          for (const sentence of saySentences) {
            const sentenceNums = new Set(extractNumbers(sentence));
            const matchedNum = cellNums.find(num => sentenceNums.has(num));
            if (!matchedNum || !matchesExhibitCellContext(sentence, cellCtx, promptWords)) continue;
            const studentAlreadyStated = knownSentences.some(
              s => extractNumbers(s).includes(matchedNum) && matchesExhibitCellContext(s, cellCtx, promptWords),
            );
            if (!studentAlreadyStated) {
              return {
                ok: false,
                reason: `Reply discloses unreleased exhibit ${exhibit.id} (number "${matchedNum}" in exhibit context)`,
              };
            }
          }
        }
        const normalizedCell = normalizePhrase(cell);
        if (!normalizedCell || /^\d+(?:\s+\d+)*$/.test(normalizedCell)) continue;
        const collapsedCell = normalizedCell.replaceAll(" ", "");
        if (
          normalizedCell.length >= 4 &&
          !normalizedBaseline.includes(normalizedCell) &&
          (matchesTerm(normalizedSay, normalizedCell) || (normalizedCell.includes(" ") && collapsedSay.includes(collapsedCell)))
        ) {
          return { ok: false, reason: `Reply discloses unreleased exhibit ${exhibit.id} without passing release rules` };
        }
        const cellNovel = difference(contentWords(cell), baselineWords);
        if (cellNovel.size === 0) continue;
        const shared = overlapCount(sayNovelWords, cellNovel);
        if (cellNovel.size === 1) {
          const [onlyWord] = cellNovel;
          if (onlyWord.length >= 4 && shared === 1) {
            return { ok: false, reason: `Reply discloses unreleased exhibit ${exhibit.id} without passing release rules` };
          }
          continue;
        }
        if (shared >= 2 && shared / cellNovel.size >= FACT_OVERLAP_THRESHOLD) {
          return { ok: false, reason: `Reply discloses unreleased exhibit ${exhibit.id} without passing release rules` };
        }
      }
    }
  }

  // Check if say discloses worked exhibit rows/columns excluded from plan.exhibits.
  for (const worked of workedExhibits.cells) {
    const cellNums = extractNumbers(worked.cell).filter(num => !interviewerInputNumbers.has(num));
    if (cellNums.length === 0) continue;
    for (const sentence of saySentences) {
      const sentenceNums = new Set(extractNumbers(sentence));
      const matchedNum = cellNums.find(num => sentenceNums.has(num));
      if (!matchedNum || !matchesExhibitCellContext(sentence, worked, promptWords)) continue;
      const studentAlreadyStated = knownSentences.some(
        s => extractNumbers(s).includes(matchedNum) && matchesExhibitCellContext(s, worked, promptWords),
      );
      if (!studentAlreadyStated) {
        return {
          ok: false,
          reason: `Reply discloses worked exhibit answer from ${worked.tableId} (number "${matchedNum}" in worked context)`,
        };
      }
    }
  }

  // Validate scaled and currency quantities in context so reused bare numbers (e.g. "1" bottle per box)
  // cannot authorize ungrounded quantities like "Rs 1 crore".
  for (const qty of extractQuantities(say)) {
    if (unreleasedItemQuantities.has(qty)) {
      return { ok: false, reason: `Reply contains quantity "${qty}" from an unreleased fact or exhibit` };
    }
    if (!allowedQuantities.has(qty)) {
      return { ok: false, reason: `Quantity "${qty}" is not grounded in prompt, revealed facts/exhibits, or student input` };
    }
  }

  // Check sentences against private recommendation, synthesis points, and solution lines.
  const privateTargets = [
    ...extractPrivateLines(ctx.plan.caseContext.recommendation),
    ...ctx.plan.synthesisPoints,
    ...extractPrivateLines(ctx.plan.caseContext.solution),
  ];
  for (const sentence of saySentences) {
    const sentenceNovel = difference(contentWords(sentence), baselineWords);
    if (sentenceNovel.size < 3) continue;
    for (const target of privateTargets) {
      const targetNovel = difference(contentWords(target), baselineWords);
      if (targetNovel.size < 3) continue;
      const shared = overlapCount(sentenceNovel, targetNovel);
      const denom = Math.min(sentenceNovel.size, targetNovel.size);
      if (shared >= 3 && shared / denom >= LEAK_OVERLAP_THRESHOLD) {
        return { ok: false, reason: "Reply closely repeats private solution, recommendation, or synthesis point" };
      }
    }
  }

  // Check against unmentioned decision tree branches.
  const branchLabels = [
    ...(ctx.plan.tree?.nodes.map(n => n.label) ?? []),
    ...ctx.plan.branches,
  ];
  for (const label of new Set(branchLabels)) {
    const shortRe = shortBranchRegex(label);
    if (shortRe) {
      if (!shortRe.test(baselineText) && shortRe.test(say)) {
        return { ok: false, reason: `Reply names unmentioned tree branch "${label}"` };
      }
      continue;
    }
    const normalizedLabel = normalizePhrase(label);
    if (!normalizedLabel || normalizedBaseline.includes(normalizedLabel)) continue;
    const labelWords = contentWords(label);
    const labelNovel = difference(labelWords, baselineWords);
    if (labelNovel.size === 0) continue;
    // A whole label is private even when each of its words alone is fine, such as "Company-specific".
    if (normalizedLabel.includes(" ") && normalizedLabel.length >= 6 && normalizedSay.includes(normalizedLabel)) {
      return { ok: false, reason: `Reply names unmentioned tree branch "${label}"` };
    }
    if (labelWords.size === 1) {
      const [onlyWord] = labelNovel;
      if (alreadyBroughtUp(onlyWord, baselineWords, baselineText)) continue;
      if (onlyWord.length >= 3 && !GENERIC_SHORT_BRANCH_WORDS.has(onlyWord) && sayNovelWords.has(onlyWord)) {
        return { ok: false, reason: `Reply names unmentioned tree branch "${label}"` };
      }
      continue;
    }
    if (labelNovel.size < 2) continue;
    for (const sentence of saySentences) {
      const sentenceNovel = difference(contentWords(sentence), baselineWords);
      const shared = overlapCount(sentenceNovel, labelNovel);
      if (shared >= 2 && shared / labelNovel.size >= BRANCH_OVERLAP_THRESHOLD) {
        return { ok: false, reason: `Reply closely matches unmentioned tree branch "${label}"` };
      }
    }
  }

  return { ok: true, reply };
}

export type SemanticGuardMock = (input: {
  system: string;
  prompt: string;
}) => GuardVerdict | Promise<GuardVerdict>;

function formatExhibitForGuard(exhibit: InterviewPlan["exhibits"][number]): string {
  const rows = exhibit.cells.map(row => row.join(" | ")).join(" ; ");
  return `${exhibit.id} (${exhibit.stage}): ${rows}`;
}

export async function runSemanticGuard(args: {
  plan: InterviewPlan;
  reply: Turn;
  candidateHistory: string[];
  whiteboardText: string;
  revealedFactIds: Set<string>;
  revealedExhibitIds?: Set<string>;
  timeoutMs?: number;
  mock?: SemanticGuardMock;
  /** The first model already failed, before a spending limit paused this check. */
  backupOnly?: boolean;
  /** Gets the run of a model that failed before the backup was tried. */
  log?: (run: Run) => void;
}): Promise<{ ok: boolean; reason?: string; run: Run }> {
  const timeoutMs = args.timeoutMs ?? GUARD_TIMEOUT_MS;
  const revealedExhibitIds = args.revealedExhibitIds ?? new Set<string>();
  const revealedFactTexts = args.plan.facts
    .filter(f => args.revealedFactIds.has(f.id))
    .map(f => f.text);
  const unreleasedFactTexts = args.plan.facts
    .filter(f => !args.revealedFactIds.has(f.id))
    .map(f => `${f.id} (${f.stage}): ${f.text}`);
  const revealedExhibitTexts = args.plan.exhibits
    .filter(e => revealedExhibitIds.has(e.id))
    .map(formatExhibitForGuard);
  const unreleasedExhibitTexts = args.plan.exhibits
    .filter(e => !revealedExhibitIds.has(e.id))
    .map(formatExhibitForGuard);
  const workedExhibitTexts = extractWorkedExhibitData(args.plan).summaryLines;
  const prompt = buildGuardPrompt({
    plan: args.plan,
    reply: args.reply,
    candidateHistory: args.candidateHistory,
    whiteboardText: args.whiteboardText,
    revealedFactTexts,
    unreleasedFactTexts,
    revealedExhibitTexts,
    unreleasedExhibitTexts,
    workedExhibitTexts,
  });

  const started = Date.now();
  const run: Run = {
    modelId: args.mock ? "mock-guard" : "unconfigured",
    promptVersion: GUARD_PROMPT_VERSION,
    rubricVersion: null,
    latencyMs: 0,
    usage: null,
    costUsd: args.mock ? 0 : null,
    outcome: "failed",
  };

  const failures: FailedCall[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let verdict: GuardVerdict;
    if (args.mock) {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Guard timed out")), timeoutMs);
      });
      const raw = await Promise.race([Promise.resolve(args.mock({ system: guardSystem, prompt })), timeoutPromise]);
      verdict = guardVerdictSchema.parse(raw);
      run.latencyMs = Date.now() - started;
    } else {
      run.modelId = resolveModelId("guard");
      const result = await llmObject("guard", {
        system: guardSystem,
        prompt,
        schema: guardVerdictSchema,
        timeoutMs,
        backup: args.backupOnly ? "only" : true,
        onFailure: call => failures.push(call),
      });
      run.modelId = result.meta.modelId;
      run.latencyMs = result.meta.latencyMs;
      run.usage = result.meta.usage;
      run.costUsd = result.meta.costUsd;
      verdict = result.object;
    }
    if (verdict.leaks) {
      run.outcome = "rejected";
      run.reason = verdict.reason.trim() || "Guard detected private answer leakage";
      return { ok: false, reason: run.reason, run };
    }
    run.outcome = "accepted";
    return { ok: true, run };
  } catch (error) {
    if (error instanceof SpendLimitError) throw error;
    run.latencyMs = Date.now() - started;
    run.outcome = "failed";
    run.reason = failureKind(error);
    Object.assign(run, failures.pop());
    return { ok: false, reason: "Guard check failed or timed out", run };
  } finally {
    if (timer) clearTimeout(timer);
    for (const call of failures) args.log?.(failedRun(call, GUARD_PROMPT_VERSION));
  }
}
