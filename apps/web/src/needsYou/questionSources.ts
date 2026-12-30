// custom: shared by the panel, reply cards, lists and voice (tkstang/related-questions)
import type { QuestionSources } from "@tscode/shared/mobile-spaces/listedNeeds";
import { create } from "zustand";

export const useQuestionSources = create<
  QuestionSources & {
    readonly metasPending: boolean;
    readonly parentOf: (
      key: string,
      lead: string,
      unread?: Set<string>,
    ) => string | null | undefined;
  }
>(() => ({
  shells: new Map(),
  metasPending: true,
  parentOf: () => null,
  teams: [],
}));
