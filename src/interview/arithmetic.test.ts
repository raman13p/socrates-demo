import test from "node:test";
import assert from "node:assert/strict";
import { figures, readCalculations, readNumber } from "./arithmetic";

const verdicts = (text: string) => readCalculations(text).map(calculation => calculation.correct);

test("reads whole chains with normal operator order", () => {
  for (const text of [
    "50 / 200 = 25%",
    "100 + 200 + 300 = 600",
    "2 x 3 x 4 = 24",
    "2x3 = 6",
    "2x3 + 4 + 5 = 15",
    "1200 - 700 - 200 = 300",
    "1000 x 500 = 5 lakh",
    "20% of 500 = 100",
    "100 + 20 x 3 = 160",
    "2,00,000 / 4 is about 50k",
    "1200 - 1500 = -300",
  ]) {
    assert.deepEqual(verdicts(text), [true], text);
  }
});

test("marks wrong versions of each example as wrong", () => {
  for (const text of [
    "50 / 200 = 40%",
    "100 + 200 + 300 = 500",
    "2 x 3 x 4 = 12",
    "2x3 = 5",
    "1200 - 700 - 200 = 500",
    "1000 x 500 = 5 crore",
    "100 + 20 x 3 = 360",
    "10 / 0 = 0",
  ]) {
    assert.deepEqual(verdicts(text), [false], text);
  }
});

test("understands units on inputs and results, within 5%", () => {
  assert.deepEqual(verdicts("2 lakh + 50k = 2.5 lakh"), [true]);
  assert.deepEqual(verdicts("3 crore / 1.5 million = 20"), [true]);
  assert.deepEqual(verdicts("2 billion / 4 = 500 mn"), [true]);
  assert.deepEqual(verdicts("₹5 thousand x 12 = 61,000"), [true]);
  assert.deepEqual(verdicts("₹5 thousand x 12 = 70,000"), [false]);
  assert.deepEqual(readNumber("₹1,00,000"), { value: 100000, percent: false });
  assert.deepEqual(readNumber("25%"), { value: 0.25, percent: true });
  assert.equal(readNumber("5 dozen"), null);
});

test("reads each step of a running calculation", () => {
  assert.deepEqual(verdicts("100 x 2 = 200 x 3 = 600"), [true, true]);
  assert.deepEqual(verdicts("20% of 500 = 100. Then 100 * 4 = 410, and 50 / 2 = 40"), [true, true, false]);
});

test("reads Western comma groups of 7+ digits", () => {
  assert.deepEqual(verdicts("500,000 x 2 = 1,000,000"), [true]);
  assert.deepEqual(verdicts("1,000,000 / 2 = 500,000"), [true]);
  assert.deepEqual(verdicts("500,000 x 2 = 1,000"), [false]);
  assert.deepEqual(figures("Revenue is 1,000,000").map(figure => figure.value), [1000000]);
});

test("keeps the sign of a negative starting term and of a negative step", () => {
  assert.deepEqual(verdicts("-300 + 500 = 200"), [true]);
  assert.deepEqual(verdicts("-300 + 500 = 800"), [false]);
  assert.deepEqual(verdicts("1200 - 1500 = -300 + 500 = 200"), [true, true]);
  assert.deepEqual(verdicts("Revenue - 300 x 2 = 600"), [true]);
});

test("understands spoken percent and plural scale words", () => {
  assert.deepEqual(verdicts("50 / 200 = 25 percent"), [true]);
  assert.deepEqual(verdicts("50 / 200 = 40 percent"), [false]);
  assert.deepEqual(verdicts("2 million x 3 = 6 millions"), [true]);
  assert.deepEqual(verdicts("500 x 4 = 2 thousands"), [true]);
  assert.deepEqual(verdicts("3 billions / 2 = 1.5 billion"), [true]);
});

test("skips what it can't read with confidence", () => {
  assert.deepEqual(verdicts("100 + 5% = 105"), [null]);
  assert.deepEqual(verdicts("3 of 5 = 2"), [null]);
  assert.deepEqual(verdicts("100 + 105 + 106"), [null]);
  assert.deepEqual(verdicts("Q1 + Q2 = 300"), []);
  // The tail of a calculation whose start wasn't read is not graded on its own.
  for (const text of [
    "(500 - 300) / 500 * 100 = 40",
    "(100 + 200) * 2 + 300 = 900",
    "Q1 + 100 + 200 = 350",
    "100 * -2 + 500 = 300",
    "Q1 plus 100 + 200 = 350",
  ]) {
    assert.ok(!verdicts(text).includes(false), text);
  }
  assert.deepEqual(verdicts("50 / 2 = 25, plus 10 / 2 = 4"), [true, false]);
  assert.deepEqual(verdicts("Box 4 + 5 = 10"), [false]);
  assert.deepEqual(verdicts("I'd take 25% of the 400 customers, which is roughly a hundred"), []);
  assert.deepEqual(verdicts("No numbers here at all."), []);
});

test("figures leave out list markers but keep figures in brackets", () => {
  const tokens = (text: string) => figures(text).map(figure => figure.token);
  assert.deepEqual(tokens("1) Profit; 2) Revenue; 3) Sales"), []);
  assert.deepEqual(tokens("1. Revenue of 500\n2. Costs (about 5)\n  3) Margin 20%"), ["500", "5", "20%"]);
  assert.deepEqual(tokens("1) Revenue (about 5) and 2) Costs"), ["5"]);
  assert.deepEqual(tokens("We grew 5. Then we sold 3 lakh units in FY24, the 3rd year."), ["5", "3 lakh"]);
});
