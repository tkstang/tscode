/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-inbox): Home's ⋯ menu picks the thread Overview shows.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import { useQuietThreadShell } from "../../state/entities";
import { MenuRadioGroup, MenuRadioItem, MenuSub, MenuSubPopup, MenuSubTrigger } from "../ui/menu";
import { type OverviewThread, setOverviewThread, useOverviewThread } from "./homePreferences";

const threadKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  `${environmentId}:${threadId}`;

const sameThread = (a: OverviewThread | null, environmentId: EnvironmentId, threadId: ThreadId) =>
  a?.environmentId === environmentId && a.threadId === threadId;

/** The ⋯ menu's picker: pinned threads, plus the current choice if it is no longer pinned. */
export function OverviewThreadMenu(props: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const current = useOverviewThread((state) => state.thread);
  const pinned = props.threads.filter((thread) => thread.pinnedAt != null);
  const currentShell = useQuietThreadShell(
    current ? scopeThreadRef(current.environmentId, current.threadId) : null,
  );
  const listed = pinned.some((t) => sameThread(current, t.environmentId, t.id));
  const choices = [
    ...(current && !listed
      ? [
          {
            environmentId: current.environmentId,
            threadId: current.threadId,
            title: currentShell?.title ?? "Current thread",
          },
        ]
      : []),
    ...pinned.map((t) => ({ environmentId: t.environmentId, threadId: t.id, title: t.title })),
  ];
  return (
    <MenuSub>
      <MenuSubTrigger>Show on Overview</MenuSubTrigger>
      <MenuSubPopup>
        <MenuRadioGroup
          value={current ? threadKey(current.environmentId, current.threadId) : "none"}
          onValueChange={(value) => {
            const choice = choices.find((c) => threadKey(c.environmentId, c.threadId) === value);
            setOverviewThread(
              choice ? { environmentId: choice.environmentId, threadId: choice.threadId } : null,
            );
          }}
        >
          {choices.map((choice) => (
            <MenuRadioItem
              key={threadKey(choice.environmentId, choice.threadId)}
              value={threadKey(choice.environmentId, choice.threadId)}
              closeOnClick
            >
              <span className="max-w-64 truncate">{choice.title}</span>
            </MenuRadioItem>
          ))}
          <MenuRadioItem value="none" closeOnClick>
            None
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuSubPopup>
    </MenuSub>
  );
}
