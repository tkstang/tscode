// Custom (tkstang/voice): ported from Switchboard src/core/voice/readback.ts at 782442c.
/** Spoken words: how the page normalizes what was said. Pure: no clock, no session. */

/** Every proposal's one-line summary ends with this closing. */
export const READ_BACK_CLOSING = "Okay to proceed?";

const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: readonly [number, string][] = [
  [1_000_000_000, "billion"],
  [1_000_000, "million"],
  [1_000, "thousand"],
];

/** A whole number in words ("2000" → "two thousand"); digit by digit past a trillion. */
export function numberWords(digits: string): string {
  const value = Number(digits);
  // A leading zero is said digit by digit, so "001" and "1" stay apart.
  if (
    (digits.length > 1 && digits.startsWith("0")) ||
    !Number.isSafeInteger(value) ||
    value >= 1_000_000_000_000
  ) {
    return [...digits].map((digit) => ONES[Number(digit)]).join(" ");
  }
  return wordsOf(value);
}

function wordsOf(value: number): string {
  if (value < 20) {
    return ONES[value] as string;
  }
  if (value < 100) {
    const rest = value % 10;
    return `${TENS[Math.floor(value / 10)]}${rest === 0 ? "" : ` ${ONES[rest]}`}`;
  }
  if (value < 1000) {
    const rest = value % 100;
    return `${ONES[Math.floor(value / 100)]} hundred${rest === 0 ? "" : ` ${wordsOf(rest)}`}`;
  }
  for (const [scale, name] of SCALES) {
    if (value >= scale) {
      const rest = value % scale;
      return `${wordsOf(Math.floor(value / scale))} ${name}${rest === 0 ? "" : ` ${wordsOf(rest)}`}`;
    }
  }
  return ONES[0] as string;
}

/**
 * Spoken text as comparable words (§8): case folded, numbers as words
 * ("2,000" and "two thousand" agree; "5.5" is "five point five"), every
 * other character that isn't a letter or digit treated as a space, and
 * spacing collapsed.
 */
export function normalizeSpoken(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/gu, "$1")
    .replace(/(\d)\.(\d)/gu, "$1 point $2")
    .replace(/\d+/gu, (digits) => ` ${numberWords(digits)} `)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
