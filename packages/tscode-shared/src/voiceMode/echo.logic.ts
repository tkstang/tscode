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
