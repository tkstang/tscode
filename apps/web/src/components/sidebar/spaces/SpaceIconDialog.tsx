/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/space-dots): every icon, any emoji or letters for a Space, with T3's own picker.
import type { ProjectIconOverride } from "@t3tools/contracts/project";
import { useState } from "react";

import { textDirection } from "~/textDirection";
import { ProjectIconGlyph } from "../../ProjectFavicon";
import {
  initialProjectIconDraft,
  ProjectIconPicker,
  projectIconFromDraft,
} from "../../settings/ProjectIconPickerDialog";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import type { SidebarSpace } from "./sidebarSpaces.logic";

export default function SpaceIconDialog(props: {
  readonly space: SidebarSpace;
  readonly onPick: (icon: ProjectIconOverride) => void;
  readonly onClose: () => void;
}) {
  const { space, onClose } = props;
  const [draft, setDraft] = useState(() => initialProjectIconDraft(space.icon, space.name));
  const icon = projectIconFromDraft(draft);
  const save = () => {
    if (!icon) return;
    props.onPick(icon);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="w-full sm:w-[32rem]">
        <DialogHeader>
          <DialogTitle>Choose Space icon</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <ProjectIconPicker
            draft={draft}
            savedIcon={space.icon?.kind === "lucide" ? space.icon.name : null}
            onDraftChange={setDraft}
            onEnter={save}
            preview={
              <div className="flex h-9 items-center gap-2 rounded-lg border border-border/60 px-2 text-sm font-medium">
                <span className="grid size-5 shrink-0 place-items-center">
                  {icon ? <ProjectIconGlyph icon={icon} className="size-4" /> : null}
                </span>
                <span className="min-w-0 flex-1 truncate" dir={textDirection(space.name)}>
                  {space.name}
                </span>
              </div>
            }
          />
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!icon}>
            Save icon
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
