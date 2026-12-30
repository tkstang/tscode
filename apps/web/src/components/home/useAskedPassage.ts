// Custom (tkstang/home-cards): scrolls a card to the passage its question comes from, and marks it.
import type { OpenQuestion } from "@tscode/shared/mobile-spaces/openQuestions.logic";
import { useLayoutEffect, useRef } from "react";

import { explanationOf, markExplanation, mentionOf } from "../chat/needsCard/explanation";

/** Above the passage, in pixels. */
const MARGIN = 16;

export function useAskedPassage(input: {
  readonly question: OpenQuestion | null;
  readonly label: string | null;
  /** Something else once the text to look in is another one, null while there is none. */
  readonly source: string | null;
  readonly isCurrent: boolean;
}) {
  const { label, source, isCurrent } = input;
  const bodyRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLDivElement>(null);
  const hasScrolled = useRef(false);
  const questionId = input.question?.id ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the place depends on where the rendered text put the label
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (questionId === null || source === null || body === null || hasScrolled.current) return;
    const reply = sourceRef.current;
    const passage =
      label && reply ? (explanationOf(label, reply) ?? mentionOf(label, reply)) : null;
    // Without one, the start: the reply that asked is on top.
    if (passage === null) body.scrollTop = 0;
    else {
      const by = passage.getBoundingClientRect().top - body.getBoundingClientRect().top - MARGIN;
      body.scrollTop += by;
      if (isCurrent) markExplanation(passage);
    }
  }, [questionId, label, source, isCurrent]);
  return {
    bodyRef,
    sourceRef,
    onScrolled: () => {
      hasScrolled.current = true;
    },
  };
}
