// Custom (tkstang/needs-card): where a message explains what it needs. Home's cards look there too
// (tkstang/home-cards).

const BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,td";
const escaped = (label: string) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The element that starts with a need's label, a heading before anything else. */
export function explanationOf(
  label: string,
  message: Element,
  /** Its needs themselves, which begin with the label too. */
  card?: HTMLElement,
): HTMLElement | null {
  const starts = new RegExp(`^\\s*${escaped(label)}(?![\\w-])`, "i");
  const found = [...message.querySelectorAll<HTMLElement>(BLOCKS)].filter(
    (element) => card?.contains(element) !== true && starts.test(element.textContent),
  );
  return found.find((element) => element.tagName.startsWith("H")) ?? found[0] ?? null;
}

/** The first element that names a label anywhere, a heading before anything else. */
export function mentionOf(label: string, message: Element): HTMLElement | null {
  const names = new RegExp(`(?<![\\w-])${escaped(label)}(?![\\w-])`, "i");
  const found = [...message.querySelectorAll<HTMLElement>(BLOCKS)].filter((element) =>
    names.test(element.textContent),
  );
  return found.find((element) => element.tagName.startsWith("H")) ?? found[0] ?? null;
}

/** Shows for a moment which one it is. */
export function markExplanation(element: HTMLElement): void {
  element.animate(
    [
      { backgroundColor: "color-mix(in srgb, var(--primary) 20%, transparent)" },
      { backgroundColor: "transparent" },
    ],
    { duration: 1600 },
  );
}
