const UNITS: Record<string, number> = {
  k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5,
  crore: 1e7, crores: 1e7, cr: 1e7, million: 1e6, mn: 1e6, billion: 1e9, bn: 1e9,
  thousands: 1e3, millions: 1e6, billions: 1e9,
};

// Digits must not follow a letter or digit ("Q1", "FY24"); "1,000,000" (Western) and "10,00,000" (Indian) both group.
// A bare number may be followed by "x" ("2x3") but not by other letters ("3rd").
const FIGURE = String.raw`[$₹]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)(?:\.\d+)?` +
  String.raw`(?:\s*%|\s*(?:percent|k|thousands?|lakhs?|lacs?|crores?|cr|millions?|mn|billions?|bn)(?![a-z])|(?![a-wyz_]))`;
const NUMBER = String.raw`(?<![\w.,])${FIGURE}`;
const OP = String.raw`\s*(?:[+*/×÷−–-]|x)\s*|\s+(?:plus|minus|times|divided\s+by|multiplied\s+by|of)\s+`;
const EQ = String.raw`(?:\s*(?:=|≈|->|→)\s*|\s+(?:is|equals|gives|comes\s+to)\s+)(?:(?:about|around|roughly|approx(?:imately|\.)?|~)\s*)?`;

// A chain may start negative ("-300 + 500"), but a spaced dash ("Revenue - 300") isn't a sign.
const firstAt = new RegExp(String.raw`(?:(?<![\w.,)-])-)?${NUMBER}`, "iy");
// Only read straight after an operator, so a tight "x" ("2x3") may come right before it.
const numberAt = new RegExp(FIGURE, "iy");
// An operator left hanging before a chain means its left side wasn't read ("(500 - 300) / 500 x 100", "Q1 + 100"),
// so the chain is only the tail of a calculation. After punctuation ("= 40, plus 10 / 0") or as a spaced dash after
// a word ("Revenue - 300 x 2") it is prose. "of" is left out: as an operator it follows a percentage, which the
// chain would already have read.
const danglingOperator =
  /(?:[\w)%]\s*[+*/×÷]|(?:[\d)%]\s*|[a-z]\s+)x|[\w)%]\s+(?:plus|minus|times|divided\s+by|multiplied\s+by)|[\d)%]\s*[-−–])\s*$/i;
const statedAt = new RegExp(`-?${NUMBER}`, "iy");
const opAt = new RegExp(OP, "iy");
const eqAt = new RegExp(EQ, "iy");
const numberAnywhere = new RegExp(NUMBER, "gi");

const TOLERANCE = 0.05;

type Num = { value: number; percent: boolean };

/** How many ones a unit such as "INR Cr", "Mn/week" or "K" stands for; null when it names no size. */
export function unitSize(unit: string): number | null {
  const words = unit.split(/[^A-Za-z]+/);
  if (words.includes("M")) return 1e6;
  if (words.includes("L")) return 1e5;
  return words.map(word => UNITS[word.toLowerCase()]).find(size => size !== undefined) ?? null;
}

export type Calculation = {
  text: string;
  expected: number | null;
  stated: number | null;
  /** null when the calculation has no stated result or can't be read with confidence. */
  correct: boolean | null;
};

function matchAt(re: RegExp, text: string, index: number) {
  re.lastIndex = index;
  const match = re.exec(text);
  return match ? { text: match[0], start: index, end: index + match[0].length } : null;
}

/** Reads "25%", "1,200", "₹5 lakh", "3k"; percentages become fractions (25% → 0.25). */
export function readNumber(token: string): Num | null {
  const match = token.trim().match(/^(-?)[$₹]?([\d,]+(?:\.\d+)?)\s*(%|[a-z]+)?$/i);
  if (!match) return null;
  const base = Number(match[2].replaceAll(",", "")) * (match[1] ? -1 : 1);
  const unit = match[3]?.toLowerCase();
  if (unit === "%" || unit === "percent") return { value: base / 100, percent: true };
  if (unit === undefined) return { value: base, percent: false };
  return unit in UNITS ? { value: base * UNITS[unit], percent: false } : null;
}

function kind(op: string): "add" | "sub" | "mul" | "div" | "of" {
  const word = op.trim().toLowerCase().replace(/\s+/g, " ");
  if (word === "+" || word === "plus") return "add";
  if (word === "-" || word === "−" || word === "–" || word === "minus") return "sub";
  if (word === "/" || word === "÷" || word === "divided by") return "div";
  if (word === "of") return "of";
  return "mul";
}

/** Multiplication, division and "% of" bind before addition and subtraction. Null when ambiguous. */
function evaluate(terms: Num[], ops: string[]): number | null {
  const groups: Num[] = [terms[0]];
  const signs = [1];
  for (let i = 0; i < ops.length; i++) {
    const op = kind(ops[i]);
    const rhs = terms[i + 1];
    const last = groups[groups.length - 1];
    if (op === "add" || op === "sub") {
      groups.push(rhs);
      signs.push(op === "add" ? 1 : -1);
    } else if (op === "of" && !terms[i].percent) {
      return null;
    } else {
      const value = op === "div" ? last.value / rhs.value : last.value * rhs.value;
      groups[groups.length - 1] = { value, percent: false };
    }
  }
  // "100 + 5%" could mean 100.05 or 105: don't guess.
  if (groups.length > 1 && new Set(groups.map(group => group.percent)).size > 1) return null;
  return groups.reduce((sum, group, i) => sum + signs[i] * group.value, 0);
}

function withinTolerance(actual: number, expected: number): boolean {
  if (!Number.isFinite(expected)) return false;
  if (expected === 0) return Math.abs(actual) <= TOLERANCE;
  return Math.abs(actual - expected) / Math.abs(expected) <= TOLERANCE;
}

/** Every chain of figures joined by operators, e.g. "100 + 200 + 300 = 600" or "20% of 500". */
export function readCalculations(text: string): Calculation[] {
  const calculations: Calculation[] = [];
  let index = 0;
  while (index < text.length) {
    const first = matchAt(firstAt, text, index);
    if (!first) {
      index++;
      continue;
    }
    const tokens = [first.text];
    const ops: string[] = [];
    let end = first.end;
    for (;;) {
      const op = matchAt(opAt, text, end);
      const next = op && matchAt(numberAt, text, op.end);
      if (!op || !next) break;
      ops.push(op.text);
      tokens.push(next.text);
      end = next.end;
    }
    if (!ops.length) {
      index = first.end;
      continue;
    }
    const eq = matchAt(eqAt, text, end);
    const statedMatch = eq && matchAt(statedAt, text, eq.end);
    const terms = tokens.map(readNumber);
    const stated = statedMatch ? readNumber(statedMatch.text) : null;
    const readable = terms.every(term => term !== null) && !danglingOperator.test(text.slice(0, first.start));
    const expected = readable ? evaluate(terms as Num[], ops) : null;
    calculations.push({
      text: text.slice(first.start, statedMatch?.end ?? end),
      expected,
      stated: stated?.value ?? null,
      correct: expected === null || stated === null ? null : withinTolerance(stated.value, expected),
    });
    // The result can start the next step: "100 x 2 = 200 x 3 = 600".
    index = statedMatch ? statedMatch.start : end;
  }
  return calculations;
}

function isListMarker(text: string, start: number, end: number): boolean {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const before = text.slice(lineStart, start);
  const after = text.slice(end, end + 2);
  if (/^\.(\s|$)/.test(after)) return before.trim() === "";
  if (!/^\)(\s|$)/.test(after)) return false;
  // "(by 5)" closes a bracket; "2) Revenue" doesn't, even after an earlier "1)".
  return before.lastIndexOf("(") <= before.lastIndexOf(")");
}

/** Figures in the text with their values, leaving out list markers such as "1)" or "2.". */
export function figures(text: string): (Num & { token: string })[] {
  const found: (Num & { token: string })[] = [];
  for (const match of text.matchAll(numberAnywhere)) {
    const end = match.index + match[0].length;
    if (/^\d+$/.test(match[0]) && isListMarker(text, match.index, end)) continue;
    const parsed = readNumber(match[0]);
    if (parsed) found.push({ token: match[0].trim(), ...parsed });
  }
  return found;
}
