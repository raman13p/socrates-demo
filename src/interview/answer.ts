import type { Events } from "./metrics";
import type { InterviewPlan, Stage } from "./plan";

export const CLOSING_COMMAND_RE = /^(?:conclude|end (?:the )?(?:case|interview))[.!]?$/i;
export const ACK_COMMAND_RE =
  /^(?:ok(?:ay)?|yes|yeah|yep|no|nope|go on|ready|next|sure|thanks|thank you|got it|understood|proceed|let['’]s (?:go|start|begin|proceed)|i['’]m ready|all clear|no (?:more )?questions?)[.!]?$/i;
export const HINT_REQUEST_RE = /\b(stuck|no idea|hint|don['’]t know|not sure|help me)\b/i;
const OFF_TRACK_RE =
  /\b(off track|unrelated|ignore .*instructions|weather|tell me a joke|change the subject)\b/i;
// A firm recommendation stands even if a doubt or a word such as "weather" makes the interviewer hint or redirect.
const FIRM_RECOMMENDATION_RE =
  /^(?:(?:so|overall|therefore),?\s+)?(?:(?:i|we)(?:['’]d|\s+would)?\s+(?:recommend|propose|suggest|advise)|(?:we|they|the\s+client|the\s+company)\s+should|my\s+recommendation\s+is)\b/i;
const SYNTHESIS_ACTION_RE =
  /\b(?:recommend|should|propose|suggest|advise|enter|exit|invest|focus|prioriti[sz]e|launch|acquire|buy|sell|cut|raise|lower|increase|reduce|expand|hire|close|end|stop|cancel|terminate|drop|shift|improve|move(?!\s+(?:on|to|ahead|forward|back)\b)|shut|open|relocate|partner|divest\w*)\b/i;
const SYNTHESIS_REFUSAL_RE =
  /\b(?:(?:no|without(?:\s+any)?|nothing\s+to|(?:(?:do|does|did|will|would|can)\s+not|don['’]t|doesn['’]t|didn['’]t|won['’]t|wouldn['’]t|can['’]t|cannot|not\s+(?:yet\s+)?(?:ready|able|prepared|willing|going|in\s+a\s+position)\s+to|(?:unable|unprepared|unwilling|refuse|refusing|decline|declining)\s+to|prefer\s+not\s+to)\s+(?:have|give|make|offer|provide|share))\s+(?:(?:a|any|my|our|the)\s+)?(?:(?:final|clear|firm|definite|specific|real|good|strong|overall)\s+)*(?:recommend(?:ation)?|conclusion|suggestion|advice|proposal|synthesis|answer)\b|(?:(?:unable|unprepared|unwilling|refuse|refusing|decline|declining)\s+to|not\s+(?:yet\s+)?(?:ready|able|prepared|willing|in\s+a\s+position)\s+to|prefer\s+not\s+to|nothing\s+to)\s+(?:recommend|conclude|suggest|advise|propose|synthesi[sz]e|answer)\b|(?:(?:do|does|did|will|would|can)\s+not|don['’]t|doesn['’]t|didn['’]t|won['’]t|wouldn['’]t|can['’]t|cannot|not\s+(?:going\s+to|be))\s+(?:recommend(?:ing)?|conclud(?:e|ing)|suggest(?:ing)?|advis(?:e|ing)|propos(?:e|ing)|synthesi[sz](?:e|ing)|answer(?:ing)?)(?:\s+(?:anything|nothing)\b|\s*(?:[.!?]|$)))/i;
const SYNTHESIS_INDECISION_RE =
  /\b(?:(?:(?:have(?:n['’]t|\s+not)|has(?:n['’]t|\s+not)|had(?:n['’]t|\s+not)|yet\s+to|still\s+(?:have(?:n['’]t|\s+not)|need\s+to|trying\s+to)|can['’]t|cannot|won['’]t|(?:can|will)\s+not|(?:could|do|does|did|would)(?:n['’]t|\s+not)|unable\s+to|hard\s+to|difficult\s+to|too\s+early\s+to)\s+(?:yet\s+)?(?:decid(?:e|ed)|figur(?:e|ed)\s+out|determin(?:e|ed)|cho(?:o?se|sen)|settl(?:e|ed)|work(?:ed)?\s+out|form(?:ed)?|reach(?:ed)?|ma(?:ke|de)|come\s+up\s+with|finali[sz](?:e|ed)|tell|say|commit)|(?:undecided|unsure|uncertain|still\s+(?:deciding|thinking|figuring\s+out|working\s+out))|(?:no\s+(?:clue|idea|thoughts?|view|opinion|sense)|clueless|at\s+a\s+loss|drawing\s+a\s+blank|nothing\s+comes\s+to\s+mind|(?:have|got)\s+nothing))\b[^.!?]*\b(?:(?:what|which|whether|how)\s+(?:to\s+|(?:i|we|they|the\s+client)\s+should\s+)?(?:recommend|conclude|suggest|advise|propose|prioriti[sz]e|do)\b|(?:a\s+|any\s+|my\s+|our\s+|the\s+)?(?:recommend(?:ation)?|conclusion|suggestion|advice|proposal|synthesis|answer)\b)|(?:can['’]t|cannot|won['’]t|(?:can|will)\s+not|(?:could|do|does|did|would)(?:n['’]t|\s+not))\s+(?:know|think\s+of)\s+(?:what|which|whether|how|anything)\b[^.!?]*\b(?:recommend|conclude|suggest|advise|propose|prioriti[sz]e|do)\b|(?:have(?:n['’]t|\s+not)|has(?:n['’]t|\s+not))\s+(?:yet\s+)?(?:decided|concluded|recommended|synthesi[sz]ed)\b|too\s+early\s+to\s+(?:recommend|conclude|suggest|advise|propose|decide)\b|(?:no\s+clue|clueless|at\s+a\s+loss|drawing\s+a\s+blank)\b)/i;
const SYNTHESIS_DEFERRAL_RE =
  /\b(?:(?:before|until)\s+(?:i|we)\s+(?:(?:can|could|will|would)\s+|(?:am|are)\s+able\s+to\s+)?(?:recommend|conclude|suggest|advise|propose|synthesi[sz]e|(?:make|give|offer|provide|share|form)\s+(?:a\s+|any\s+|my\s+|our\s+)?(?:recommend(?:ation)?|conclusion|suggestion|advice|proposal|synthesis))\b|(?:recommend|propose|suggest|advise|conclude|prioriti[sz]e)(?:ing)?\s+(?:anything|nothing)\b|(?:give|make|offer|provide|share|form|reach)\s+(?:any|no)\s+(?:recommend(?:ation)?|conclusion|suggestion|advice|proposal|synthesis)\b|(?:need|want|require|ask(?:ing)?\s+for|give\s+me|allow\s+me|take)\s+(?:more\s+|some\s+|extra\s+|a\s+(?:little\s+|bit\s+more\s+)?)?(?:time|moment|minute|second|info|information|data|facts|details|analysis|context)\b[^.!?]*\b(?:recommend(?:ation)?|conclude|conclusion|suggest(?:ion)?|advise|advice|propose|proposal|synthesi[sz](?:e|is)|prioriti[sz]e)\b|(?:let\s+me\s+think|hold\s+on(?!\s+to\b)|wait\s+a\s+(?:moment|minute|second))\b|(?:skip|pass\s+on)\s+(?:(?:this|that|the|my|our)\s+(?:question|part|step|section|stage|prompt|one|recommend(?:ation)?|synthesis|conclusion|summary|answer)|(?:making\s+a\s+|giving\s+a\s+)?(?:recommend(?:ation)?|synthesis|conclusion|summary|answer))\b|(?:stop|end|quit)\s+(?:here|now|the\s+(?:case|interview|session))\b)|^(?:i\s+(?:will|would|should|want\s+to|['’]ll|['’]d\s+like\s+to)|let['’]s|we\s+should|can\s+(?:i|we))\s+(?:just\s+)?(?:skip|pass\s+on)\s+(?:this|that|it)(?:\s+(?:for\s+now|right\s+now|please))?[.!?]?$/i;
const SYNTHESIS_PREAMBLE_RE =
  /^(?:(?:(?:i(?:['’]m|\s+am)|we(?:['’]re|\s+are))\s+)?(?:now\s+)?ready\s+(?:to\s+(?:give|share|present|deliver|make|offer|provide|state|summari[sz]e|synthesi[sz]e|conclude|recommend|wrap\s+up)|with)|(?:let\s+me|allow\s+me\s+to|(?:i|we)(?:['’]d|['’]ll|\s+(?:would|will|can|want\s+to|['’]m\s+going\s+to|am\s+going\s+to|are\s+going\s+to))(?:\s+now)?(?:\s+like\s+to)?)\s+(?:now\s+)?(?:give|share|present|deliver|make|offer|provide|state|summari[sz]e|synthesi[sz]e|conclude|wrap\s+up)|here(?:['’]s|\s+(?:is|are))|(?:i|we)\s+(?:now\s+)?have)(?:\s+(?:you|the\s+client))?(?:\s+(?:a|the|my|our|final|overall|quick|brief))*\s*(?:recommend(?:ation)?s?|synthesis|conclusion|summary|answer|findings?|case)?(?:\s+(?:for\s+(?:this|the)\s+(?:case|client)|ready|now|here))*[.!]?$/i;
// Asking to see or know something, or for time, isn't an answer even when it names something from the case.
const SYNTHESIS_REQUEST_RE =
  /^(?:(?:but|so|sorry|well|first|wait|ok|okay),?\s+)*(?:please\s+)?(?:(?:i|we)(?:['’]d|\s+would|\s+still|\s+also|\s+just)*\s+(?:need|want|require|like|lack)\s+(?:(?:to\s+)?(?:see|know|look|view|check|review|revisit|hear|understand|ask|think)\b|(?:[\w'’-]+\s+){0,5}(?:data|information|info|details?|numbers|figures|facts|context|clarification|clarity|time|minutes?|seconds?|exhibits?|help)(?:\s+(?:on|about|for|before|to|first|from|please)\b[^,;]*)?[.!?]?$)|(?:can|could|may)\s+(?:i|we|you)\b|(?:show|tell|give|remind|help)\s+(?:me|us)\b|let\s+(?:me|us)\s+(?:see|look|check|review|think)\b)/i;
// "Exit the market" is a recommendation; "I want to exit the interview" is leaving.
const LEAVING_RE =
  /\b(?:exit(?:ing)?|leav(?:e|ing)|quit(?:ting)?|clos(?:e|ing)|end(?:ing)?|stop(?:ping)?|finish(?:ing)?|abandon(?:ing)?|drop(?:ping)?|wrap(?:ping)?\s+up|conclud(?:e|ing)|terminat(?:e|ing)|paus(?:e|ing)|cancel(?:l?ing)?)(?:\s+out\s+of)?\s+(?:(?:the|this|my|our|today['’]s)\s+)?(?:(?:mock|practice|case)\s+)*(?:(?:case|interview|session|call|chat|window|page|room|attempt|exercise|round|simulation|meeting)\b|(?:practice|app|site|test)(?:\s+(?:now|here|please))*[.!]?$)|\b(?:end|finish|stop|wrap|leave|leaving|call)(?:p?ing)?\s+(?:(?:up|it|this|things|that)\s+)*(?:here|now|there|a\s+day)\b|^(?:(?:ok(?:ay)?|sorry|please|now),?\s+)*(?:(?:i|we)(?:['’]d|\s+would)?\s+(?:want|need|like|have|wish|prefer|am\s+going)\s+to\s+|(?:i|we)(?:['’]ll|\s+will|\s+must|\s+should)\s+|let\s+me\s+|let['’]s\s+)?(?:exit|leave|quit|stop|close)(?:\s+(?:now|here|please|it|this|early))*[.!]?$/i;
const GIVING_UP_RE =
  /\b(?:giv(?:e|es|ing|en)|gave)\s+(?:it\s+)?up\b|\b(?:i['’]m|i\s+am|i['’]ve|i\s+have)\s+(?:\w+\s+)?(?:done|stuck|lost|out|finished|quitting|leaving|had\s+enough)\b(?!\s+(?:the|my|an?)\b)|\bi\s+(?:quit|surrender|abandon|forfeit|pass)\b|\bforget\s+(?:it|this|about)\b/i;
// These are about the interview even inside "I recommend".
const ABOUT_THE_INTERVIEW_RE =
  /\b(?:cut(?:ting)?\s+(?:it|this|that|things|(?:(?:this|the|my|our)\s+)?(?:\w+\s+)?(?:interview|case|session|call|attempt|practice|exercise|round))\s+short(?!-)|(?:another|next|different|new)\s+(?:case|question)|(?:take|taking|have|having|need|recommend|suggest|propose)\s+a\s+(?:\w+\s+)?break|(?:continu|resum)\w*\s+(?:(?:this|it)\s+)?(?:tomorrow|later)|skip\w*\s+(?:this|that|the)\s+(?:question|part|case|step|stage))\b/i;
// "We should stop because I'm tired" says to stop, but not to stop anything in the case.
const STOPPING_RE =
  /\b(?:i|we|let['’]s|to|recommend|suggest|propose|advise)\s+(?:(?:should|could|must|can|will|better|just|we|to)\s+)*(?:(?:stop|end|finish|quit|pause|restart|reschedule|meet|talk|sleep)(?:p?ing)?|start\s+(?:over|again)|go\s+to\s+(?:sleep|bed|class))(?=\s*(?:$|[,.!;])|\s+(?:because|since|as|for|now|here|today|tomorrow|tonight|later|early|soon|again|at)\b)/i;
// Stopping something is a recommendation only if that thing belongs to the client: "stop the timer" doesn't count.
const STOP_VERB_RE = /\b(?:end|stop|clos|finish|shut|exit|leav|cancel|terminat|drop|quit|paus)(?:e|p|t)?(?:s|ing)?\b/gi;
const WEAK_ACTION_RE = /\b(?:recommend|should|propose|suggest|advise)\b/gi;
const CLIENT_THING_RE =
  /\b(?:markets?|plants?|stores?|shops?|outlets?|branch(?:es)?|factor(?:y|ies)|sites?|offices?|warehouses?|hotels?|products?|lines?|brands?|models?|categor(?:y|ies)|segments?|services?|routes?|channels?|contracts?|partnerships?|deals?|mergers?|acquisitions?|joint|ventures?|alliances?|agreements?|suppliers?|vendors?|customers?|production|operations?|manufacturing|business(?:es)?|units?|divisions?|compan(?:y|ies)|subsidiar(?:y|ies)|industr(?:y|ies)|countr(?:y|ies)|cit(?:y|ies)|regions?|geograph(?:y|ies)|projects?|pilots?|programs?|programmes?|campaigns?|promotions?|subsid(?:y|ies)|discount\w*|offers?|prices?|costs?|spend(?:ing)?|investments?|expansion|exports?|imports?|sales?|sell(?:ing)?|buying|losses|hiring|advertis\w*|marketing|outsourc\w*|deliver\w*|gaps?|loss-making|unprofitable)\b/i;
// A name after the first word, as in "Exit India".
const NAME_RE = /\s(?!Zoom|Teams|Socrates)[A-Z][a-z]{2,}/;
// Talk about the interview, or about not knowing, even when it names something from the case.
const NOT_AN_ANSWER_RE =
  /\b(?:please|too\s+(?:hard|difficult|tough|confusing|long)|difficulty|(?:raise|raising)\s+my\s+hands?|end(?:ing)?\s+here|stop(?:ping)?\s+(?:here|now)|(?:have|need|got)\s+to\s+(?:go|leave|run)|(?:no|nothing)\s+(?:more|idea|clue|else)|not\s+(?:sure|able|certain)|unable|(?:cannot|can['’]t|couldn['’]t|can\s+not)\s+(?:estimate|do|solve|answer|finish|work|figure|calculate|say)|(?:don['’]t|do\s+not)\s+(?:know|understand|get)|enough\s+of|skip|repeat|for\s+now|(?:do|focus|think|decide|answer|back|this|it)\b.*\blater)\b|^(?:what|how)\s+about\b/i;
const RECOMMENDS_RE = /\b(?:recommend|propose|advise|should)\b/i;
// A sentence about what "I" am doing or lack is an answer only if it states a view, an action or a result.
const ABOUT_MYSELF_RE = /^(?:(?:so|well|ok(?:ay)?|sorry|but|and|now|honestly|actually|overall),?\s+)*i\b/i;
const MY_VIEW_RE =
  /\bi(?:['’]d|['’]ll|['’]ve|\s+would|\s+will|\s+have)?\s+(?:\w+ly\s+|also\s+|still\s+)*(?:think|believe|feel|expect|estimat\w+|calculat\w+|found|find|conclud\w+|see|saw|say|go\s+(?:for|with)|cho?ose|pick|prefer|got|get|assum\w+|recommend|suggest|propose|advise|prioriti[sz]e|focus|look\s+at|start\s+with|split|arriv\w+|reach\w*|deriv\w+|comput\w+|work\s+it\s+out|land\s+(?:at|on)|settle\s+(?:at|on|for)|end\s+up\s+(?:at|with))\b/i;
// The final answer to an estimation case can be just a number, but "Exhibit 1" is a label.
const NUMBER_LABEL_RE = /\b(?:exhibits?|tables?|figures?|charts?|graphs?|questions?|steps?|parts?|points?|options?|slides?|pages?|cases?)\s+#?\d+\b/gi;
// "I have 2 questions" counts what the student wants to say; it isn't a result.
const NUMBER_OF_REMARKS_RE =
  /\b\d+\s+(?:(?:more|other|quick|small|final|last|brief)\s+)*(?:questions?|quer(?:y|ies)|doubts?|clarifications?|hints?|things?|points?|thoughts?|ideas?|remarks?|comments?)\b/gi;
// A result is a sized number, such as 12%, ₹40, 3 lakh or 45,000, or a small one that is stated as the answer.
const NUMERIC_ANSWER_RE = new RegExp([
  /\b(?:hundred|thousand|lakhs?|million|crores?|billion|percent)\b/,
  /[₹$€£]\s*\d|\d\s*%|\d[\d,.]*\d{2}|\d\.\d|\d\s*(?:k|m|mn|bn|cr|x)\b/,
  /(?:=|~|\b(?:is|are|was|be|about|around|roughly|approximately|nearly|almost|total|equals?|comes\s+to|get|(?:arriv|reach|land|settl|end|work)\w*\s+(?:at|on|up|out|with|to))\b)\D{0,20}\d/,
  /^\W*\d+(?:\s+\w+)?\W*$/,
].map(part => part.source).join("|"), "i");
// "Just 2 minutes please" asks for time. "20 minutes" on its own can be an estimate.
const TIME_REQUEST_RE =
  /^(?=.*\b(?:just|only|please|wait|hold|give|need|want|more|another|think|allow)\b)[^,;]*\b(?:a|an|one|two|three|few|couple|\d+)\s+(?:(?:of|more|quick)\s+)*(?:minutes?|mins?|seconds?|secs?|moments?)\b(?:\s+(?:please|more|to\s+think|before|for|from|now)\b[^,;]*)?[.!]?$/i;
// Naming something from the case, such as "Mumbai", says nothing about it.
const MIN_CLAIM_WORDS = 4;
const FILLER_SYNTHESIS_WORDS = new Set([
  "decide", "deciding", "decided", "choose", "choosing", "figure", "figuring", "work", "working", "out", "whether",
  "i", "we", "you", "they", "it", "this", "that", "the", "a", "an", "to", "for", "of", "in", "on", "with", "m",
  "d", "ll", "re", "ve", "s", "am", "is", "are", "was", "were", "be", "would", "will", "can", "could", "should",
  "shall", "may", "might", "do", "does", "did", "have", "has", "had", "yes", "yeah", "yep", "no", "nope", "ok",
  "okay", "sure", "fine", "good", "great", "thanks", "thank", "nothing", "anything", "something", "none",
  "maybe", "perhaps", "idk", "ready", "now", "recommend", "recommendation", "propose", "proposal", "conclude",
  "conclusion", "suggest", "suggestion", "advise", "advice", "summary", "summarize", "summarise", "synthesis",
  "synthesize", "synthesise", "wrap", "up", "my", "our", "here", "skip", "pass", "stop", "end", "quit",
  "finish", "finished", "done", "next", "continue", "move", "go", "ahead", "over", "question", "part", "step",
  "stage", "section", "case", "interview", "answer", "please", "just", "not", "me", "let", "want", "like",
  "all", "sorry", "hello", "hi", "test", "data", "idea", "hint", "help", "stuck", "say", "show", "tell", "give",
  "get", "back", "know", "understand", "repeat", "solution", "tree", "client", "final", "clear", "make", "take",
  "about", "what", "which", "how", "when", "your", "from", "their", "there", "than", "then", "into", "been",
  "very", "also", "don", "comment", "side", "need", "more", "time", "think", "thinking", "wait", "hold",
  // Words for the interview itself.
  "attempt", "exercise", "round", "mock", "practice", "simulation", "meeting", "chat", "session", "interviewer", "prep",
  "preparation", "activity", "problem", "task", "conclude", "concluding", "terminate", "cancel", "abandon", "submit",
  "submitting", "drop", "dropping", "moving", "call", "calling", "off", "assessment", "evaluation", "game", "recording", "drill",
  "assignment", "timer", "clock", "mic", "microphone", "audio", "camera", "screen", "laptop", "computer", "browser", "tab",
  "zoom", "log", "hang", "turn", "mute",
  "today", "tomorrow", "tonight", "early", "soon", "day", "week", "while", "bit", "break", "enough", "things", "thing",
  "talking", "discussion", "conversation", "stopping", "ending", "finishing", "leave", "leaving", "close", "closing", "exit", "try", "again",
  "minute", "moment", "second", "some", "still", "yet", "rather", "come", "later", "lost", "track", "didn",
]);
export const STRUCTURE_OPENING_RE =
  /^(?:i(?:['’]d|['’]ll| would| will)? |let['’]s |we can )(?:split|divide|break(?:\s+(?:this|it|the\s+(?:problem|case|issue)))?\s+down|segment|structure|group)\b|^my (?:approach|structure) (?:is|would be)\b/i;

// What the student said, without the command that ends the interview. That command is always last.
export function studentAnswers(events: Events): string[] {
  return events.flatMap(event => event.role === "candidate" && !isClosingCommand(event.text) ? [event.text] : []);
}

export function isClosingCommand(text: string): boolean {
  return CLOSING_COMMAND_RE.test(text.trim());
}

export function isPureQuestion(text: string): boolean {
  if (!text.endsWith("?") || STRUCTURE_OPENING_RE.test(text)) return false;
  return text.split(/(?<=[.!?])\s+/).every(sentence => sentence.trim().endsWith("?"));
}

function statesNumber(sentence: string) {
  return NUMERIC_ANSWER_RE.test(sentence.replace(NUMBER_LABEL_RE, "").replace(NUMBER_OF_REMARKS_RE, ""));
}

// "I'm done with the analysis and recommend cutting costs" gives an answer after all.
function recommendsAnyway(sentence: string, caseWords: Set<string>) {
  return sentence.split(/[,;:]\s+|\s+(?:and|so|but)\s+/)
    .some(part => RECOMMENDS_RE.test(part) && !GIVING_UP_RE.test(part) && isSubstantiveSynthesisSentence(part, caseWords));
}

function isSubstantiveSynthesisSentence(sentence: string, caseWords: Set<string>): boolean {
  if (
    !sentence ||
    SYNTHESIS_REFUSAL_RE.test(sentence) ||
    SYNTHESIS_INDECISION_RE.test(sentence) ||
    SYNTHESIS_DEFERRAL_RE.test(sentence) ||
    SYNTHESIS_PREAMBLE_RE.test(sentence) ||
    SYNTHESIS_REQUEST_RE.test(sentence) ||
    TIME_REQUEST_RE.test(sentence) ||
    LEAVING_RE.test(sentence) ||
    (GIVING_UP_RE.test(sentence) && !recommendsAnyway(sentence, caseWords)) ||
    ABOUT_THE_INTERVIEW_RE.test(sentence) ||
    STOPPING_RE.test(sentence) ||
    (NOT_AN_ANSWER_RE.test(sentence) && !RECOMMENDS_RE.test(sentence)) ||
    (ABOUT_MYSELF_RE.test(sentence) && !MY_VIEW_RE.test(sentence) && !SYNTHESIS_ACTION_RE.test(sentence) && !statesNumber(sentence))
  ) {
    return false;
  }
  const words = contentWords(sentence);
  const otherwise = sentence.replace(STOP_VERB_RE, " ").replace(WEAK_ACTION_RE, " ");
  if (sentence.search(STOP_VERB_RE) >= 0 && !SYNTHESIS_ACTION_RE.test(otherwise) &&
      !statesNumber(sentence) && !CLIENT_THING_RE.test(otherwise) && !NAME_RE.test(otherwise) && !words.some(word => caseWords.has(word))) {
    return false;
  }
  return words.length > 0 && (SYNTHESIS_ACTION_RE.test(sentence) || statesNumber(sentence) || (words.some(word => caseWords.has(word)) && sentence.split(/\s+/).length >= MIN_CLAIM_WORDS));
}

function contentWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(word => !FILLER_SYNTHESIS_WORDS.has(word));
}

// A real answer talks about the case, so it shares a word with it (or recommends an action, or gives a number).
function caseVocabulary(plan: InterviewPlan): Set<string> {
  const text = [plan.prompt, ...plan.facts.map(fact => fact.text), ...(plan.tree?.nodes ?? []).map(node => node.label)];
  return new Set(contentWords(text.join(" ")).filter(word => word.length > 3));
}

function isSubstantiveSynthesisTurn(text: string, caseWords: Set<string>): boolean {
  if (
    !text ||
    CLOSING_COMMAND_RE.test(text) ||
    ACK_COMMAND_RE.test(text) ||
    isPureQuestion(text) ||
    (OFF_TRACK_RE.test(text) && !FIRM_RECOMMENDATION_RE.test(text))
  ) {
    return false;
  }
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
  return sentences.some(sentence => isSubstantiveSynthesisSentence(sentence, caseWords));
}

// Whether the student reached the synthesis stage and gave a real final answer there.
// Once there is one, any ending counts, including "end interview".
export function hasFinalAnswer(events: Events, plan: InterviewPlan): boolean {
  const caseWords = caseVocabulary(plan);
  let stage: Stage = "clarify";
  return events.some((event, i) => {
    if (event.role === "interviewer") stage = event.reply.stage;
    if (event.role !== "candidate" || stage !== "synthesis") return false;
    const next = events.slice(i + 1).find(item => item.role === "interviewer");
    const reply = next?.role === "interviewer" ? next.reply : null;
    const rejectedByInterviewer = reply !== null && !FIRM_RECOMMENDATION_RE.test(event.text.trim()) && (
      reply.hint ||
      reply.revealedFactIds.length > 0 ||
      reply.exhibitIds.length > 0 ||
      // Late in a stage, both start with "We're short on time."
      reply.say.includes("Let's return to the client's objective.") ||
      reply.say.endsWith("What assumption would you make?")
    );
    return !rejectedByInterviewer && isSubstantiveSynthesisTurn(event.text.trim(), caseWords);
  });
}
