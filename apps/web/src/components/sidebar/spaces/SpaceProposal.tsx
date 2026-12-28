/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-proposals): Space changes an agent proposes in chat, applied on a click.
import * as Equal from "effect/Equal";
import type { ReactNode } from "react";
import { useState } from "react";
import { create } from "zustand";

import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { randomUUID } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { Button } from "../../ui/button";
import type { SidebarSpace } from "./sidebarSpaces.logic";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import { refuseFollowedEdit } from "./spaceFollow";
import {
  parseSpaceProposal,
  planSpaceProposal,
  type ProposalCard,
  type ProposalSources,
  type SpaceProposal as Proposal,
} from "./spaceProposal.logic";

interface Applied {
  readonly cards: readonly ProposalCard[];
  readonly before: ReadonlyArray<SidebarSpace>;
  readonly after: ReadonlyArray<SidebarSpace>;
}

/** By the block's text, since scrolling a message away unmounts it. Until the app restarts. */
const useAppliedProposals = create<Readonly<Record<string, Applied>>>(() => ({}));

// Outside the component: React Compiler can't compile a computed key in a pattern.
function forgetApplied(code: string) {
  const { [code]: _undone, ...rest } = useAppliedProposals.getState();
  useAppliedProposals.setState(rest, true);
}

export function SpaceProposal(props: { readonly code: string; readonly fallback: ReactNode }) {
  const proposal = parseSpaceProposal(props.code);
  return proposal ? <ProposalBox code={props.code} proposal={proposal} /> : props.fallback;
}

function useProposalSources(): ProposalSources {
  const projects = new Map<string, { key: string; name: string }>();
  for (const project of useSidebarProjectGroups()) {
    for (const member of project.memberProjects) {
      projects.set(`${member.environmentId}:${member.id}`, {
        key: project.projectKey,
        name: project.displayName,
      });
    }
  }
  const groups = new Map<string, { name: string; projectRefs: string[] }>();
  const threads = new Map<string, string>();
  for (const thread of useQuietThreadShells()) {
    threads.set(thread.id, thread.title);
    if (!thread.group || thread.archivedAt !== null) continue;
    const group = groups.get(thread.group.id) ?? { name: thread.group.name, projectRefs: [] };
    const ref = `${thread.environmentId}:${thread.projectId}`;
    if (!group.projectRefs.includes(ref)) group.projectRefs.push(ref);
    groups.set(thread.group.id, group);
  }
  return { projects, groups, threads };
}

function ProposalBox({ code, proposal }: { readonly code: string; readonly proposal: Proposal }) {
  const [seed, setSeed] = useState(randomUUID);
  const sources = useProposalSources();
  const spaces = useSidebarSpacesStore((state) => state.spaces);
  const applied = useAppliedProposals((state) => state[code]);
  const plan = planSpaceProposal(proposal, spaces, sources, seed);
  const cards = applied?.cards ?? plan.cards;
  // Another window that only switches Space hands over an equal copy.
  const undoable =
    applied !== undefined && (applied.after === spaces || Equal.equals(applied.after, spaces));
  const status = applied
    ? undoable
      ? "Applied."
      : "Applied. Your Spaces have changed since, so change them back by hand."
    : plan.problem;

  const apply = () => {
    if (plan.problem !== null || refuseFollowedEdit()) return;
    useSidebarSpacesStore.getState().replaceSpaces(plan.spaces);
    useAppliedProposals.setState({
      [code]: { cards: plan.cards, before: spaces, after: plan.spaces },
    });
  };
  const undo = () => {
    if (!applied || refuseFollowedEdit()) return;
    useSidebarSpacesStore.getState().replaceSpaces(applied.before);
    forgetApplied(code);
    // Applied again, its Spaces are new ones: no older Undo or dialog may still mean them.
    setSeed(randomUUID());
  };

  return (
    <section
      aria-label="Proposed Spaces"
      data-space-proposal
      className="my-3 overflow-hidden rounded-lg border border-border bg-card text-sm"
    >
      {/* No ul, li, p or h4: the chat's Markdown styles would add bullets and margins. */}
      <div className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
        Proposed Spaces
      </div>
      <div role="list" className="divide-y divide-border">
        {cards.map((card, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a block's changes never reorder
          <div role="listitem" key={index} className="px-3 py-2">
            <div className="font-medium">{card.title}</div>
            <div className="text-xs text-muted-foreground">{card.note}</div>
            {card.rows.length > 0 ? (
              <div role="list" className="mt-1.5 space-y-0.5">
                {card.rows.map((row) => (
                  <div role="listitem" key={`${row.sign}${row.member}`} className="flex gap-2">
                    <span aria-hidden className="w-3 shrink-0 text-muted-foreground">
                      {row.sign}
                    </span>
                    <span className="sr-only">{row.sign === "+" ? "Add" : "Take out"}</span>
                    <span className="w-14 shrink-0 text-muted-foreground">{row.kind}</span>
                    <span className="min-w-0 break-words">{row.name}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 border-t border-border px-3 py-2">
        <div role="status" className="min-w-0 flex-1 text-xs text-muted-foreground">
          {status}
        </div>
        {applied ? (
          undoable ? (
            <Button size="sm" variant="outline" onClick={undo}>
              Undo
            </Button>
          ) : null
        ) : (
          <Button size="sm" disabled={plan.problem !== null} onClick={apply}>
            Apply
          </Button>
        )}
      </div>
    </section>
  );
}
