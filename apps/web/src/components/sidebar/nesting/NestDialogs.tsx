/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/thread-nesting, tkstang/group-nesting): Nest under… and New subgroup….
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroupName } from "@t3tools/client-runtime/state/thread-groups";
import { threadLinkMatcher } from "@t3tools/client-runtime/thread-link-picker";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { CornerDownRightIcon, MessageSquareIcon, PinIcon } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";

import { randomUUID } from "~/lib/utils";
import { readThreadShells } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { DialogWindow } from "../../DialogWindow";
import { useSetThreadGroups } from "../../ThreadGroupDialog";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Command, CommandInput, CommandItem, CommandList } from "../../ui/command";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { PickerRowContent } from "../../ui/picker-row-content";
import { countOf } from "../bulk/bulkSend.logic";
import { SuperpinIcon } from "../superpin/SuperpinsView";
import { useSuperpins } from "../superpin/superpinStore";
import { createSubgroup } from "./groupMenuActions";

type Thread = EnvironmentThreadShell;
const keyOf = (thread: Thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const titleOf = (thread: Thread) => thread.title.trim() || "Untitled thread";

interface NestRequest {
  readonly kind: "nest";
  readonly threads: readonly Thread[];
  /** How many of them are pinned, and lose their pin. */
  readonly pinned: number;
  /** The threads that can hold all of them, in list order. */
  readonly holders: readonly Thread[];
  readonly onNest: (parentKey: string) => void;
}
interface SubgroupRequest {
  readonly kind: "subgroup";
  readonly group: ThreadGroup;
  /** The group's threads that aren't settled. */
  readonly members: readonly Thread[];
  readonly picked: readonly Thread[];
}

const useRequest = create<{
  readonly request: ((NestRequest | SubgroupRequest) & { readonly id: string }) | null;
}>(() => ({ request: null }));

export function openNestDialog(request: NestRequest | SubgroupRequest) {
  useRequest.setState({ request: { ...request, id: randomUUID() } });
}

export function NestDialogHost() {
  const request = useRequest((state) => state.request);
  if (request === null) return null;
  const close = () => {
    if (useRequest.getState().request === request) useRequest.setState({ request: null });
  };
  return (
    <DialogWindow key={request.id} onWindowClosed={close}>
      {request.kind === "nest" ? (
        <NestUnderDialog request={request} close={close} />
      ) : (
        <SubgroupDialog request={request} close={close} />
      )}
    </DialogWindow>
  );
}

function NestUnderDialog({ request, close }: { request: NestRequest; close: () => void }) {
  const { threads, pinned, holders } = request;
  const [query, setQuery] = useState("");
  const matches = threadLinkMatcher(query);
  const found = holders.filter((thread) => matches(`${thread.title} ${thread.group?.name ?? ""}`));
  const what = threads.length === 1 ? titleOf(threads[0]!) : countOf(threads.length, "thread");
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{pinned > 0 ? "Unpin and nest under…" : "Nest under…"}</DialogTitle>
          <DialogDescription>
            {pinned > 0 ? (
              <>
                <PinIcon
                  aria-hidden
                  className="me-1 inline size-3.5 fill-current text-destructive"
                />
                {"Pinned threads can't be nested. "}
                {threads.length === 1
                  ? `Picking a thread takes the pin off ${what}.`
                  : `Picking a thread takes the pin off ${pinned} of ${what}.`}
              </>
            ) : (
              `Pick the thread that ${what} lists under, in that one's group.`
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Command mode="none" value={query} onValueChange={setQuery} aria-label="Nest under">
            <CommandInput placeholder="Search threads" />
            <CommandList className="max-h-80 overflow-y-auto">
              {found.length === 0 ? (
                <div role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {holders.length === 0
                    ? "No thread in this list can hold it."
                    : "No threads found."}
                </div>
              ) : (
                found.map((thread) => (
                  <CommandItem
                    key={keyOf(thread)}
                    value={keyOf(thread)}
                    onClick={() => {
                      close();
                      request.onNest(keyOf(thread));
                    }}
                  >
                    <PickerRowContent
                      icon={<MessageSquareIcon aria-hidden className="size-4 shrink-0" />}
                      title={
                        <span className="truncate" dir={textDirection(thread.title)}>
                          {titleOf(thread)}
                        </span>
                      }
                      description={
                        thread.group ? (
                          <span className="truncate text-xs text-muted-foreground">
                            {thread.group.name}
                          </span>
                        ) : null
                      }
                    />
                  </CommandItem>
                ))
              )}
            </CommandList>
          </Command>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function SubgroupDialog({ request, close }: { request: SubgroupRequest; close: () => void }) {
  const superpins = useSuperpins((state) => state.keys);
  const { group, members } = request;
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () => new Set(request.picked.map(keyOf)),
  );
  const [busy, setBusy] = useState(false);
  const setGroups = useSetThreadGroups();
  const groupName = threadGroupName(name);
  const taken =
    groupName !== null &&
    readThreadShells().some(
      (thread) =>
        thread.archivedAt === null && thread.group?.name.toLowerCase() === groupName.toLowerCase(),
    );
  const moving = members.filter((thread) => picked.has(keyOf(thread)));
  const problem = taken
    ? `There is already a group named ${groupName}.`
    : moving.length === members.length
      ? `Leave at least one thread in ${group.name}, or it would be gone.`
      : null;
  const ready = groupName !== null && moving.length > 0 && problem === null && !busy;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    if (await createSubgroup({ outer: group, name: groupName, threads: moving, setGroups }))
      return close();
    setBusy(false);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <span className="flex items-center gap-2">
                <CornerDownRightIcon aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 truncate">{`New subgroup in ${group.name}`}</span>
              </span>
            </DialogTitle>
            <DialogDescription>Name it and pick the threads that go in.</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Input
              aria-label="Subgroup name"
              autoFocus
              placeholder="Subgroup name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
            />
            <div
              role="group"
              aria-label="Threads"
              className="mt-3 flex max-h-72 flex-col overflow-y-auto"
            >
              {members.map((thread) => {
                const key = keyOf(thread);
                return (
                  <label
                    key={key}
                    className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-sm hover:bg-accent"
                  >
                    <Checkbox
                      checked={picked.has(key)}
                      disabled={busy}
                      onCheckedChange={(checked) =>
                        setPicked((keys) => {
                          const next = new Set(keys);
                          if (checked) next.add(key);
                          else next.delete(key);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1 truncate" dir={textDirection(thread.title)}>
                      {titleOf(thread)}
                    </span>
                    {superpins.includes(key) ? (
                      <SuperpinIcon
                        aria-label="Superpinned"
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                    ) : thread.pinnedAt == null ? null : (
                      <PinIcon aria-label="Pinned" className="size-3 shrink-0 opacity-65" />
                    )}
                  </label>
                );
              })}
            </div>
            <div role="status" className="mt-2 min-h-5 text-sm text-muted-foreground">
              {problem}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready}>
              {moving.length === 0
                ? "Create subgroup"
                : `Create with ${countOf(moving.length, "thread")}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
