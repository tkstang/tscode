// Custom (tkstang/voice): whether words heard just as voice spoke are its own echo. See
// fork/features/voice-internals.md.

/** One spelling for words a transcript writes several ways. */
const SAME: Readonly<Record<string, string>> = { okay: "ok", yeah: "yes", yep: "yes", yup: "yes" };
const wordsOf = (text: string) =>
  text
    .split(" ")
    .filter(Boolean)
    .map((word) => SAME[word] ?? word);

/**
 * Timing alone can't tell: people answer within half a second, sooner than an echo can be ruled out
 * (Thomas, 2026-12-26: every quick "yes" was refused, over and over). An echo repeats what voice
 * said, so its words decide. Both texts are normalized (`normalizeSpoken`).
 */
export function soundsLikeEcho(
  heard: string,
  /** What voice was saying, or had just said. */
  spoken: string,
  how: {
    /** They began while it was audible; after that only its last words can come back. */
    readonly during: boolean;
    /** All of what it was saying is known. */
    readonly complete: boolean;
  },
): boolean {
  const words = wordsOf(heard);
  const said = wordsOf(spoken);
  if (words.length === 0 || said.length === 0) return true;
  const audible = new Set(how.during ? said : said.slice(-(words.length + 2)));
  // A question comes back as its own words, never as "yes" and then them.
  if (words[0] === "yes" && !audible.has("yes")) return false;
  if (!how.complete) return true;
  return words.filter((word) => audible.has(word)).length * 2 >= words.length;
}

/** Words that stop voice mid-sentence. */
const STOPS: ReadonlySet<string> = new Set(["stop", "wait", "hold-on", "no", "actually"]);
/** Plain answers. */
const REPLIES: ReadonlySet<string> = new Set(["yes", "ok", "sure", "go-ahead"]);
/** Picking what voice read out. */
const PICKS: ReadonlySet<string> = new Set(
  "option one two three four five six seven eight nine ten first second third fourth fifth".split(
    " ",
  ),
);
/** From this many words on, a turn over voice is Thomas talking, not a stray sound. */
export const LONG_UTTERANCE_WORDS = 4;

/**
 * What to do with words that began while voice was audible: `cut` voice and answer them, `answer`
 * them once it has finished, or `drop` them. Voice's own sound can come back garbled, as a word it
 * never said, so a short turn is kept only when it stops voice or answers it. Never evidence for an
 * act: that is `soundsLikeEcho`'s. Both texts are normalized.
 */
export function wordsOverVoice(
  heard: string,
  /** What voice was saying. */
  spoken: string,
  /** Its length doesn't show that someone was talking. */
  short: boolean,
): "cut" | "answer" | "drop" {
  const words = phrases(heard);
  const stops = words.some((word) => STOPS.has(word));
  // Alone these are kept even if voice has just said them, or a quick "yes" could vanish; an act on
  // one is still refused as a possible echo, and voice asks again.
  const plain = words.every((word) => STOPS.has(word) || REPLIES.has(word));
  if (words.length === 0 || (!plain && repeats(words, phrases(spoken)))) return "drop";
  if (stops || words.length >= LONG_UTTERANCE_WORDS) return "cut";
  return !short || words.some((word) => REPLIES.has(word) || PICKS.has(word)) ? "answer" : "drop";
}

/** Thinking aloud: um, uh, uhm, er, hmm, mm. */
const FILLER = /^(?:u+h*m+|u+h+|e+r+m*|h+m+|m+)$/u;

/** Whether it holds nothing but thinking aloud, which wants no answer. Normalized text. */
export const onlyFillers = (heard: string): boolean =>
  phrases(heard).every((word) => FILLER.test(word));

const phrases = (text: string) =>
  wordsOf(
    text
      .replace(/\b(?:m+ h+m+|u+h+ h+u+h+|mhm+)\b/gu, "yes")
      // "You're" is one word, though normalizing splits it.
      .replace(/ (?=(?:m|re|s|t|ll|ve|d)\b)/gu, "")
      .replaceAll("hold on", "hold-on")
      .replaceAll("go ahead", "go-ahead"),
  );

function repeats(words: readonly string[], said: readonly string[]): boolean {
  if (words.length < LONG_UTTERANCE_WORDS) return words.every((word) => said.includes(word));
  // An echo adds no "yes" or "no" of its own.
  if (words.some((word) => (word === "yes" || STOPS.has(word)) && !said.includes(word)))
    return false;
  // In voice's order, since a long reply has most common words in it somewhere.
  const spoken = ` ${said.join(" ")} `;
  const pairs = words.slice(1).filter((word, at) => spoken.includes(` ${words[at]} ${word} `));
  return pairs.length * 2 >= words.length - 1;
}
