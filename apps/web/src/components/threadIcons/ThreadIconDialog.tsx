/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// custom: reuse the project picker for icons and emoji (tkstang/thread-icons)
import { useRef, useState, type CSSProperties } from "react";
import { ImagePlusIcon } from "lucide-react";
import { captainName, isCaptain } from "@tscode/shared/mobile-spaces/captains.logic";
import type { ThreadIcon } from "@tscode/shared/mobile-spaces/threadIcons";
import { useCaptainTeams } from "~/needsYou/captainTeams";
import { cn } from "~/lib/utils";
import {
  initialProjectIconDraft,
  ProjectIconPicker,
  projectIconFromDraft,
} from "../settings/ProjectIconPickerDialog";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogFooter,
  DialogPopup,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { ThreadGlyph } from "./ThreadIcon";
import { setThreadIcon, useThreadIcon, useThreadIcons } from "./store";
import { bounded, drawCrop, extent, openPicture, savePicture, type Crop } from "./picture";
import type { IconRequest } from "./dialog";

function PictureEditor({
  crop,
  change,
  choose,
  saved,
}: {
  saved: string | undefined;
  crop: Crop | null;
  change: (next: Crop) => void;
  choose: (file: File) => void;
}) {
  const progress = crop ? (crop.zoom - 1) / 4 : 0;
  const picker = useRef<HTMLInputElement>(null);
  const drag = useRef<{ left: number; top: number; crop: Crop } | null>(null);
  return (
    <div className="flex flex-col items-center gap-3">
      <input
        ref={picker}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,.heic"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) choose(file);
        }}
      />
      {crop ? (
        <>
          <canvas
            width={384}
            height={384}
            aria-label="Move picture with arrow keys"
            tabIndex={0}
            role="group"
            className="size-48 cursor-grab touch-none rounded-xl bg-muted ring-1 ring-border focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
            ref={(node) => {
              if (node) drawCrop(node, crop);
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { left: event.clientX, top: event.clientY, crop };
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const scale = extent(start.crop) / event.currentTarget.clientWidth;
              change(
                bounded({
                  ...start.crop,
                  x: start.crop.x - (event.clientX - start.left) * scale,
                  y: start.crop.y - (event.clientY - start.top) * scale,
                }),
              );
            }}
            onKeyDown={(event) => {
              const step = extent(crop) / (event.shiftKey ? 10 : 50);
              const dx = event.key === "ArrowLeft" ? 1 : event.key === "ArrowRight" ? -1 : 0;
              const dy = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
              if (!dx && !dy) return;
              event.preventDefault();
              event.stopPropagation();
              change(bounded({ ...crop, x: crop.x + dx * step, y: crop.y + dy * step }));
            }}
          />
          <p className="text-xs text-muted-foreground">Drag or use arrow keys to move.</p>
          <label className="flex w-full max-w-xs items-center gap-3 text-sm">
            Zoom
            <input
              className="settings-slider min-w-0 flex-1"
              style={
                {
                  "--settings-slider-progress": `${progress * 100}%`,
                  "--settings-slider-fill-offset": `${0.5 - progress}rem`,
                } as CSSProperties
              }
              aria-label="Zoom"
              aria-valuetext={Math.round(crop.zoom * 100) + "%"}
              type="range"
              min="1"
              max="5"
              step="0.05"
              value={crop.zoom}
              onChange={(event) =>
                change(bounded({ ...crop, zoom: event.currentTarget.valueAsNumber }))
              }
            />
            <span className="w-10 text-right text-xs tabular-nums">
              {Math.round(crop.zoom * 100)}%
            </span>
          </label>
        </>
      ) : saved ? (
        <img alt="" src={saved} className="size-48 rounded-xl" />
      ) : (
        <div className="grid size-32 place-items-center rounded-2xl border border-dashed border-border bg-muted/40">
          <ImagePlusIcon className="size-9 text-muted-foreground" aria-hidden />
        </div>
      )}
      <Button variant="outline" onClick={() => picker.current?.click()}>
        {crop || saved ? "Choose another picture" : "Choose picture…"}
      </Button>
      <div className="text-center text-xs leading-5 text-muted-foreground">
        Drop or paste a picture here.
        <br />
        PNG, JPEG, WebP, GIF (first frame) or HEIC where supported.
      </div>
    </div>
  );
}

export default function ThreadIconDialog({
  thread,
  close,
}: {
  thread: IconRequest;
  close: () => void;
}) {
  const captain = useCaptainTeams(({ teams }) => isCaptain(thread.key, thread.title, teams));
  const name = captain ? captainName(thread.title) : thread.title;
  const current = useThreadIcons(({ document }) => document.entries[thread.key]?.choice ?? null);
  const visible = useThreadIcon(thread.key);
  const [draft, setDraft] = useState(() => {
    const initial = initialProjectIconDraft(current?.kind === "picture" ? null : current, name);
    return current?.kind === "emoji" ? { ...initial, color: current.color } : initial;
  });
  const [picture, setPicture] = useState(current?.kind === "picture");
  const [crop, setCrop] = useState<Crop | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const latest = useRef(0);
  const pick = async (file: File) => {
    const index = ++latest.current;
    setError("");
    setPicture(true);
    setBusy(true);
    try {
      const decoded = await openPicture(file);
      if (index === latest.current) setCrop(decoded);
    } catch (reason) {
      if (index === latest.current)
        setError(
          reason instanceof Error && !(reason instanceof DOMException)
            ? reason.message
            : "This browser couldn’t read that picture. Try PNG or JPEG.",
        );
    }
    if (index === latest.current) setBusy(false);
  };
  const selected = projectIconFromDraft(draft);
  const choice = picture
    ? visible?.kind === "picture"
      ? visible
      : null
    : selected && selected.kind !== "monogram"
      ? { ...selected, color: draft.color }
      : null;
  const apply = (icon: ThreadIcon | null) => {
    if (!setThreadIcon(thread.key, icon)) return;
    const written = useThreadIcons.getState().document.entries[thread.key];
    close();
    const toast = toastManager.add({
      type: "success",
      title: icon ? "Thread icon changed" : "Thread icon reset",
      actionProps: {
        children: "Undo",
        onClick: () => {
          if (written) setThreadIcon(thread.key, current, written);
          toastManager.close(toast);
        },
      },
    });
  };
  const save = () => {
    if (busy || (picture && !crop)) return;
    if (picture && crop) {
      const result = savePicture(crop);
      if (!result) return setError("Couldn’t fit that picture into 20 KB. Try a simpler picture.");
      apply(result);
    } else if (choice) apply(choice);
  };
  const preview = (tile: boolean) => {
    const size = tile ? "size-11" : "size-4";
    if (picture && crop)
      return (
        <canvas
          width={192}
          height={192}
          aria-hidden
          className={cn(size, tile ? "rounded-xl" : "rounded-sm")}
          ref={(node) => {
            if (node) drawCrop(node, crop);
          }}
        />
      );
    return choice ? (
      <ThreadGlyph icon={choice} tile={tile} className={size} />
    ) : (
      <span className={cn(size, "rounded-lg bg-muted")} />
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup
        className="w-full sm:w-[32rem]"
        onPaste={(event) => {
          const file = event.clipboardData.files[0];
          if (!file) return;
          event.preventDefault();
          event.stopPropagation();
          void pick(file);
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.stopPropagation();
            setOver(true);
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOver(false);
          const file = event.dataTransfer.files[0];
          if (file) void pick(file);
        }}
      >
        <DialogHeader>
          <DialogTitle>Change thread icon</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <ProjectIconPicker
            draft={draft}
            savedIcon={current?.kind === "lucide" ? current.name : null}
            onDraftChange={(next) => {
              setDraft(next);
              setPicture(false);
              setError("");
            }}
            onEnter={save}
            picture={{
              active: picture,
              label: "Picture",
              select: () => setPicture(true),
              panel: (
                <PictureEditor
                  saved={visible?.kind === "picture" ? visible.data : undefined}
                  crop={crop}
                  change={setCrop}
                  choose={(file) => void pick(file)}
                />
              ),
            }}
            preview={
              <div
                className={cn(
                  "flex items-center gap-4 rounded-xl border border-border/60 p-3",
                  over && "bg-accent ring-2 ring-ring",
                )}
              >
                {preview(true)}
                <div className="flex min-w-0 flex-1 items-center gap-2 border-l border-border pl-4 text-sm font-medium">
                  {preview(false)}
                  <span dir="auto" className="truncate">
                    {name}
                  </span>
                </div>
              </div>
            }
          />
          {error && (
            <p role="alert" className="mt-3 text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </DialogPanel>
        <DialogFooter>
          {current && (
            <Button variant="ghost" className="me-auto" onClick={() => apply(null)}>
              {captain ? "Use the hat" : "Use the project’s icon"}
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy || (picture ? !crop : !choice)} onClick={save}>
            {busy ? "Reading picture…" : "Save icon"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
