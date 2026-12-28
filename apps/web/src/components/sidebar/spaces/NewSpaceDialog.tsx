/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-threads): names a new Space for one thread.
import { LayersPlusIcon } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";

import { randomUUID } from "~/lib/utils";
import { DialogWindow } from "../../DialogWindow";
import { Button } from "../../ui/button";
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
import { createSpace } from "./spaceActions";
import { refuseFollowedEdit } from "./spaceFollow";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

/** What the list of Spaces calls the two that aren't stored. */
const BUILT_IN_NAMES = ["all", "automations"];

interface NewSpaceRequest {
  readonly threadKey: string;
  /** False in a Space window, whose main window stays where it is. */
  readonly open: boolean;
}

const useRequest = create<{ readonly request: (NewSpaceRequest & { readonly id: string }) | null }>(
  () => ({ request: null }),
);

export function openNewSpaceDialog(request: NewSpaceRequest) {
  // Before the dialog, so nobody types a name that can't be saved.
  if (refuseFollowedEdit()) return;
  useRequest.setState({ request: { ...request, id: randomUUID() } });
}

export function NewSpaceDialogHost() {
  const request = useRequest((state) => state.request);
  if (request === null) return null;
  const close = () => {
    if (useRequest.getState().request === request) useRequest.setState({ request: null });
  };
  return (
    <DialogWindow key={request.id} onWindowClosed={close}>
      <NewSpaceDialog request={request} close={close} />
    </DialogWindow>
  );
}

function NewSpaceDialog({ request, close }: { request: NewSpaceRequest; close: () => void }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const names = useSidebarSpacesStore((state) => state.spaces).map(({ name }) =>
    name.toLowerCase(),
  );
  const taken = [...BUILT_IN_NAMES, ...names].includes(trimmed.toLowerCase());
  const ready = trimmed !== "" && !taken;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            const { threadKey, open } = request;
            if (createSpace({ name: trimmed, threadKeys: [threadKey], open }) !== null) close();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <span className="flex items-center gap-2">
                <LayersPlusIcon aria-hidden className="size-4 shrink-0" />
                New Space
              </span>
            </DialogTitle>
            <DialogDescription>Name the Space that lists this thread.</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Input
              aria-label="Space name"
              autoFocus
              placeholder="Space name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <div role="status" className="mt-2 min-h-5 text-sm text-muted-foreground">
              {taken ? `There is already a Space named ${trimmed}.` : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready}>
              Create Space
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
