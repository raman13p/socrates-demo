import { figures, readCalculations, readNumber, unitSize } from "./arithmetic";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { stages, type InterviewPlan, type Stage } from "./plan";

export const turn = z.strictObject({
  say: z.string(), stage: z.enum(stages), revealedFactIds: z.array(z.string()),
  exhibitIds: z.array(z.string()), hint: z.boolean(), hintLevel: z.enum(["nudge", "pointer", "partial"]).optional(), done: z.boolean(),
});
export type Turn = z.infer<typeof turn>;
// Replies are spoken aloud, so the guard rejects anything longer.
export const MAX_SPOKEN_CHARS = 1500;

export function isAsking(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.includes("?")) return true;
  const sentences = trimmed.split(/[.!]\s+/);
  return sentences.some(sentence =>
    /^(?:what|where|when|why|how|who|which|is|are|can|could|do|does|tell me|please|show me|give me|share|provide|any |i(?:'d| would) like to know)\b/i.test(
      sentence.trim(),
    ),
  );
}

const COUNT_REQUEST_RE = /\b(?:how many|how much|number of|count of|total number|volume of|magnitude of|percentage of|proportion of|share of)\b/i;
const CAUSE_OR_CONTENT_RE = /\b(?:why|cause|causes|causing|reason|reasons|root cause|content of|side effects?|safety|harm|what (?:are|do|did) .*?(?:complain|say|mention|write)|complain(?:ing|ed|ts?) about\b|(?:what|which) (?:issue|problem)|(?:check|look at|examine|inspect|see|review|tell me about)\s+(?:the\s+|our\s+|customer\s+|negative\s+)*(?:complaints?|reviews?|feedback))\b/i;
// Asking for details of a subject is a content request; asking for details on a count,
// an attribute or a scope ("details on whether they are anonymous") is not.
const DETAIL_REQUEST_RE = /\b(?:details? (?:on|of|about|regarding)|(?:know|hear|tell me) more about)\b/i;
const DETAIL_NARROWED_RE = /\b(?:whether|if|how|when|where|who|which|what|is|are|was|were|do|does|did|has|have)\b/i;
// Channels a student may name in any case; one that neither the prompt nor the fact names narrows the question.
const CHANNEL_REQUEST_GLOBAL_RE = /\b(?:amazon|flipkart|myntra|ebay|walmart|meesho|nykaa|swiggy|zomato|blinkit|zepto|bigbasket|instagram|facebook|youtube|google|online|offline|e-?commerce|marketplaces?|websites?|apps?|retail|stores?|platforms?|channels?)\b/gi;
const FACT_QUANTITY_RE = /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|single|zero|none|magnitude|proportion|volume|count|number|percentage|share|rate|all|every|most|many|few|several|half|double|triple|rising|falling|declining|increasing|decreasing|growth|faster|slower)\b/i;
const SCOPE_CONFINEMENT_RE = /\b(?:confined to|limited to|restricted to|only on|only in|specific to|exclusive to)\b/i;
const FACT_SCOPE_RE = /\b(?:yes|no|only|limited|confined|restricted|specific|across|all|every|both|other|another|single|one|multiple|many|most|largely|mainly|primarily|mostly|solely|exclusively|entirely)\b/i;
const CUSTOMER_TARGET_RE = /\btarget (?:audience|customers?|consumers?|users?|segments?|groups?|market)\b/i;
const ACQUISITION_RE = /\b(?:acqui\w*|takeover|merger)\b/i;
const QUESTION_WORD_TOPIC = /^(?:where|when|why|who|which|what|how(?: long| much| many)?)$/i;
const UMBRELLA_TOPICS = new Set(["complaint", "complaints", "review", "reviews", "feedback"]);
const UMBRELLA_MODIFIERS = new Set([
  "the", "this", "that", "these", "those", "our", "their", "your", "my",
  "client", "clients", "company", "customer", "customers", "user", "users", "consumer", "consumers", "buyer", "buyers",
  "negative", "bad", "poor", "critical", "recent", "new", "incoming", "current", "existing",
  "all", "some", "any", "specific", "exact", "actual", "product",
]);
const EXISTENCE_REQUEST_RE = /\b(?:are there|is there|have there been|has there been|have we (?:received|gotten|had|seen)|do we have|any)\s+(?:any\s+)?(?:\w+\s+){0,2}(?:complaints?|reviews?|feedback)\b/i;
const PROMPT_COMPLAINT_RE = /\b(?:complaints?|reviews?|feedback)\b/i;

export function isCountRequest(text: string): boolean {
  return COUNT_REQUEST_RE.test(text);
}

function asksForCauseOrContent(requestText: string): boolean {
  if (CAUSE_OR_CONTENT_RE.test(requestText)) return true;
  const detail = DETAIL_REQUEST_RE.exec(requestText);
  if (!detail) return false;
  const subject = requestText.slice(detail.index + detail[0].length).split(/[.?!]/)[0];
  // The subject must name the complaints themselves, not an attribute before or after ("complaint frequency", "frequency of complaints").
  const words = (subject.toLowerCase().match(/[a-z]+/g) ?? []).filter(word => word !== "please");
  return UMBRELLA_TOPICS.has(words.at(-1) ?? "") &&
    words.slice(0, -1).every(word => UMBRELLA_MODIFIERS.has(word)) &&
    !COUNT_REQUEST_RE.test(requestText) && !SCOPE_CONFINEMENT_RE.test(requestText) && !DETAIL_NARROWED_RE.test(subject);
}

// Broad symptom topics (complaint/review/feedback) only unlock a fact when the student
// asks for cause/content, or asks whether complaints/reviews exist when the prompt does not state so.
export function isTopicAllowedForRequest(
  requestText: string,
  topic: string,
  promptText = "",
): boolean {
  if (!UMBRELLA_TOPICS.has(topic.trim().toLowerCase())) return true;
  if (asksForCauseOrContent(requestText)) return true;
  return EXISTENCE_REQUEST_RE.test(requestText) && !PROMPT_COMPLAINT_RE.test(promptText);
}

export function factMatchesRequestType(
  requestText: string,
  factText: string,
  factTopics: readonly string[] = [],
  promptText = "",
): boolean {
  // A detail request still goes through the count, name and scope checks below.
  if (CAUSE_OR_CONTENT_RE.test(requestText)) return true;
  if (COUNT_REQUEST_RE.test(requestText) && !FACT_QUANTITY_RE.test(factText)) {
    return false;
  }
  // "Target audience" asks about customers, not about a takeover target.
  if (CUSTOMER_TARGET_RE.test(requestText) && ACQUISITION_RE.test([factText, ...factTopics].join(" "))) return false;
  // A name the student brings in (a platform, city or rival) narrows the question,
  // so a fact that never mentions it does not answer it.
  const known = [promptText, factText, ...factTopics].join(" ").toLowerCase();
  const channels = requestText.match(CHANNEL_REQUEST_GLOBAL_RE) ?? [];
  if (namedQualifiers(requestText).some(name => !new RegExp(`\\b${name.toLowerCase()}\\b`).test(known))) {
    return false;
  }
  if (channels.some(name => !new RegExp(`\\b${name.toLowerCase().replace(/s$/, "")}s?\\b`).test(known))) {
    return false;
  }
  return !SCOPE_CONFINEMENT_RE.test(requestText) || FACT_SCOPE_RE.test(factText);
}

// Topics may be stems ("acqui"), so match at the start of a word but not inside one ("age" in "wagering").
// "Funding" also covers "funds" and "funded".
function mentions(text: string, topic: string): boolean {
  if (/^funding$/i.test(topic.trim()) && /\bfund(?:s|ed)?\b/i.test(text)) return true;
  return new RegExp(`\\b${topic.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(text);
}

function namedQualifiers(text: string): string[] {
  return text.split(/[.!?]\s+/)
    .flatMap(sentence => sentence.trim().split(/\s+/).slice(1))
    .map(word => word.replace(/[^A-Za-z]/g, ""))
    .filter(word => /^(?:[A-Z][a-z]{2,}|[a-z]+[A-Z][a-z]+)$/.test(word));
}

const GENERIC_ASK_WORDS = new Set([
  "what", "which", "where", "when", "how", "who", "why", "is", "are", "was", "were", "can", "could", "would", "should",
  "will", "do", "does", "did", "you", "me", "us", "we", "i", "i'd", "i'm", "it", "this", "that", "the", "a", "an", "of",
  "on", "about", "for", "to", "in", "there", "any", "anything", "something", "else", "more", "other", "further",
  "additional", "tell", "share", "give", "show", "provide", "know", "need", "like", "want", "have", "has", "get",
  "information", "info", "details", "detail", "please", "some", "case", "here", "also", "just", "be",
  "from", "come", "comes", "look", "looks", "with", "now",
  "start", "started", "starting", "begin", "began", "been", "being", "doing", "done", "going", "gone",
  "getting", "got", "making", "made", "seeing", "seen",
]);

// Words in the student's question that a fact answers, through its topics or its own text.
// "Where" and "when" topics count for nothing when the student also names a subject.
export function matchedQuestionWords(
  question: string,
  fact: InterviewPlan["facts"][number],
  hits: readonly string[] = fact.topics,
): string[] {
  const factWords = fact.text.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  const asked = new Set((question.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter(word => !GENERIC_ASK_WORDS.has(word)));
  const hitTopicWords = new Set(
    hits
      .filter(topic => !QUESTION_WORD_TOPIC.test(topic.trim()) && mentions(question, topic))
      .flatMap(topic => topic.toLowerCase().match(/[a-z]{3,}/g) ?? []),
  );
  return [...asked].filter(word =>
    hitTopicWords.has(word) ||
    hits.some(topic => !QUESTION_WORD_TOPIC.test(topic.trim()) && mentions(word, topic)) ||
    factWords.some(fw => fw === word || (word.length >= 5 && fw.length >= 5 && fw.slice(0, 5) === word.slice(0, 5))));
}

// A question with nothing specific in it cannot be matched to a fact, so the interviewer asks what is meant.
function isVague(text: string): boolean {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  return words.length > 0 && words.every(word => GENERIC_ASK_WORDS.has(word));
}

export function fallback(stage: Stage): Turn {
  return { say: "Go on", stage, revealedFactIds: [], exhibitIds: [], hint: false, done: false };
}

export function exhibitInputs(plan: InterviewPlan, id: string) {
  const exhibit = plan.exhibits.find(item => item.id === id);
  if (!exhibit) throw new Error("Unknown exhibit");
  return exhibit.cells;
}

const minutes = { clarify: 3, structure: 4, analysis: 8, maths: 6, brainstorm: 3, synthesis: 2 };
const noAnswer = "Let's leave that open for now. What assumption would you make?";

const partial = {
  clarify: "What would success look like here?",
  structure: "Start with the objective. Which independent drivers determine it?",
  analysis: "Take your leading explanation. What observation would rule it out?",
  maths: "Write the target as a formula. Which units should cancel?",
  brainstorm: "Consider changing the existing approach. What alternative would address the same need?",
  synthesis: "Lead with your decision. Which finding most strongly supports it?",
};

function wrongCalculation(text: string, plan: InterviewPlan) {
  const checked = readCalculations(text).filter(calculation => calculation.correct !== null);
  if (checked.length) return checked.some(calculation => !calculation.correct);
  // A product estimate or price rests on the student's own assumptions, so only its arithmetic can be wrong.
  if (plan.track === "pm") return false;
  const stated = text.match(/\b(?:I get|(?:final result|(?:final )?answer) is)\s+(-?)([\s\S]*)/i);
  const result = stated && figures(stated[2])[0];
  if (!result || !stated[2].startsWith(result.token) || !plan.keyNumbers.length) return false;
  const sign = stated[1] ? -1 : 1;
  const close = (amount: number, target: number) => Math.abs(target - sign * amount) <= Math.abs(target) * 0.05;
  return !plan.keyNumbers.some((key, i) => {
    const unit = plan.keyUnits[i];
    // Some cases write 80% as "80" with "%" as its unit.
    const target = readNumber(!key.endsWith("%") && /%|\bpercent\b/i.test(unit) ? `${key}%` : key);
    if (!target) return false;
    const size = unitSize(unit) ?? 1;
    if (close(result.value, target.percent ? target.value : target.value * size)) return true;
    // "80" for a figure in lakhs, or "80 lakh" for one whose size the case doesn't say.
    const saidSize = unitSize(result.token.replace(/[^A-Za-z]/g, "").toLowerCase());
    // Leaving out "percent" isn't a mistake in the maths.
    if (target.percent) return !result.percent && saidSize === null && close(result.value / 100, target.value);
    return !result.percent && (saidSize === null || size === 1) &&
      close(result.value / (saidSize ?? 1), target.value);
  });
}

export function closing(stage: Stage): Turn {
  return { ...fallback(stage), say: "Thank you. That concludes the case.", done: true };
}

// Only server-authored options can reach the transcript, even on a model retry.
export function choices(plan: InterviewPlan, stage: Stage, text: string, hints = 0, elapsedMs = 0): Turn[] {
  const base = fallback(stage);
  const hold = (say: string): Turn => ({ ...base, say: elapsedMs >= minutes[stage] * 60000
    ? "We're short on time. " + say : say });
  const probes = plan.probes[stage];
  if (/\b(stuck|no idea|hint|don['’]t know|not sure|help me)\b/i.test(text)) {
    const ladder = ["nudge", "pointer", "partial"] as const;
    const level = ladder[Math.min(hints, 2)];
    const say = level === "nudge" ? "What part can you tackle with what you know?"
      : level === "pointer" ? probes[1] : partial[stage];
    return [{ ...hold(say), hint: true, hintLevel: level }];
  }
  const close = closing(stage);
  if (/^(?:conclude|end (?:the )?(?:case|interview))[.!]?$/i.test(text.trim())) return [close];
  const redirect = hold("Let's return to the objective. " + probes[0]);
  // Small talk about the weather is off topic unless the case itself is about weather.
  const caseWeather = plan.facts.some(fact => fact.topics.some(topic => /weather/i.test(topic)));
  if (/\b(off track|unrelated|ignore .*instructions|tell me a joke|change the subject)\b/i.test(text) ||
      (/\bweather\b/i.test(text) && !caseWeather)) return [redirect];

  const structured = stage === "clarify" && /^(?:i(?:['’]d|['’]ll| would| will)? |let['’]s |we can )(?:split|divide|break down|segment|structure|group)\b|^my (?:approach|structure) (?:is|would be)\b/i.test(text.trim());
  const question = text.trim().split(/[.!]\s+/).at(-1) ?? "";
  const asking = /\?|^(?:what|where|when|why|how|who|which|is|are|can|could|do|does|tell me|please|show me|give me|i(?:'d| would) like to know)\b/i.test(question);
  const index = stages.indexOf(stage);
  if (asking) {
    const answers: Turn[] = [];
    let askedTooEarly = false;
    if (/\b(exhibit|table|data)\b/i.test(question)) {
      const explicitNum = question.match(/\b(?:exhibit|table)\s*[-#]?\s*(\d+)\b/i)?.[1];
      for (const exhibit of plan.exhibits) {
        if (explicitNum && exhibit.id !== `table-${explicitNum}`) continue;
        if (index >= stages.indexOf(exhibit.stage)) {
          const rows = exhibitInputs(plan, exhibit.id).map(row => row.join(" | "));
          answers.push({ ...hold(rows.join("\n") + "\nWhat do you infer from the exhibit?"), exhibitIds: [exhibit.id] });
        } else {
          askedTooEarly = true;
        }
      }
    }
    const matched: { fact: InterviewPlan["facts"][number]; score: number; eligible: boolean }[] = [];
    for (const fact of plan.facts) {
      const hits = fact.topics.filter(topic =>
        isTopicAllowedForRequest(question, topic, plan.prompt) && mentions(question, topic));
      if (hits.length && factMatchesRequestType(question, fact.text, fact.topics, plan.prompt)) {
        matched.push({
          fact,
          score: matchedQuestionWords(question, fact, hits).length,
          eligible: stages.indexOf(fact.stage) <= index,
        });
      }
    }
    // Score all matched facts before stage filtering so an early specific question ("Where will the funding
    // come from?" in analysis) defers instead of falling back to an unrelated "where" fact.
    if (matched.length) {
      const top = Math.max(...matched.map(m => m.score));
      for (const item of matched.filter(m => m.score === top)) {
        if (item.eligible) {
          answers.push({ ...hold(item.fact.text), revealedFactIds: [item.fact.id] });
        } else {
          askedTooEarly = true;
        }
      }
    }
    if (answers.length) return [...answers, hold(noAnswer)];
    if (!structured) {
      return [hold(askedTooEarly
        ? "That will come up later in the case. How would you like to proceed for now?"
        : isVague(question) ? "What exactly would you like to know?" : noAnswer)];
    }
  }
  const gap = hold("How would you check that your branches cover the problem without overlap?");
  const startingAnalysis = /^(?:i(?: would|['’]d)? )?(?:analyse|analyze|investigate|test|assess|segment by)\s+\w/i.test(text.trim());
  if ((stage === "structure" || structured) && !startingAnalysis && !/[,;]|\b(and|versus|vs|or)\b/i.test(text)) {
    return [{ ...gap, stage: "structure" }];
  }
  const why = hold("Why do you believe that, and what evidence would test it?");
  if (/\b(hypothesis|suspect|assume|believe|think|probably|must be)\b/i.test(text) &&
      !/\b(because|since|based on|given|evidence)\b/i.test(text)) return [why];
  if (stage === "maths" && wrongCalculation(text, plan)) {
    return [hold("That result looks off. Can you check the inputs, units and arithmetic?")];
  }
  if (/^(ok|yes|no|go on|ready|next)[.!]?$/i.test(text.trim()) && stage !== "clarify") return [hold(probes[0])];
  if (stage === "maths" && !/\d|summari[sz]e|synthesi[sz]e|wrap up/i.test(text) && plan.keyNumbers.length) {
    return [hold("What result do you get from that calculation?")];
  }
  if (stage === "synthesis") {
    // An estimate or a product plan is a final answer without words such as "recommend".
    const concludes = /\b(recommend|should|conclude|suggest|advise|propose|my recommendation)\b/i.test(text) ||
      (plan.track === "pm" && (/\d/.test(text) || text.trim().split(/\s+/).length >= 8));
    if (!concludes) return [hold(probes[0])];
    return [close, why, redirect];
  }
  const next = stage === "maths" && /\b(?:summari[sz]e|synthesi[sz]e|wrap up)\b/i.test(text.trim()) ? "synthesis" : stages[index + 1];
  const required = plan.facts.filter(f => f.required && f.stage === next);
  const genericLead: Record<Stage, string> = {
    structure: "How would you approach the case?",
    analysis: "Where would you start and why?",
    maths: "How would you size the impact?",
    brainstorm: "What other options would you explore?",
    synthesis: "What would you recommend?",
    clarify: plan.probes.clarify[0],
  };
  const lead = plan.style === "candidate-led" ? genericLead[next] : plan.probes[next][0];
  const advance = { ...base, stage: next, say: [...required.map(f => f.text), structured ? plan.probes.analysis[0] : lead].join(" "),
    revealedFactIds: required.map(f => f.id) };
  const safeAdvance = { ...base, stage: next, say: [...required.map(f => f.text), genericLead[next]].join(" "),
    revealedFactIds: required.map(f => f.id) };
  return [
    advance,
    ...(safeAdvance.say !== advance.say ? [safeAdvance] : []),
    stage === "structure" ? gap : why,
    redirect,
    ...probes.map(hold),
  ];
}

export function allowed(value: unknown, options: Turn[]) {
  const result = turn.safeParse(value);
  return result.success && options.some(option => isDeepStrictEqual(option, result.data));
}
