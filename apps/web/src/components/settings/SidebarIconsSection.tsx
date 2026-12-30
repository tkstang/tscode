/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/sidebar-icons): the order of the footer's icons, and which ones are in More.
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Link } from "@tanstack/react-router";
import {
  AudioWaveformIcon,
  ChartNoAxesColumnIcon,
  EllipsisIcon,
  GiftIcon,
  GripVerticalIcon,
  HouseIcon,
  TimerIcon,
  InboxIcon,
  SettingsIcon,
} from "lucide-react";
import { type ComponentType, type ReactNode, useState } from "react";

import { useHiddenNavigationEntries } from "~/hooks/useHiddenNavigationEntries";
import { cn } from "~/lib/utils";
import { IssueGlyph } from "../issue/issuePresentation";
import { MetasIcon } from "../metas/MetasIcon";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { HatIcon } from "../sidebar/captains/CaptainsHat";
import { SuperpinIcon } from "../sidebar/superpin/SuperpinsView";
import {
  arrangementList,
  isDefaultArrangement,
  MORE_DIVIDER,
  moveIcon,
  type SidebarIconId,
  toggleInMore,
} from "../sidebar/icons/sidebarIcons.logic";
import {
  useAvailableSidebarIcons,
  useSidebarIconArrangement,
} from "../sidebar/icons/sidebarIconsStore";
import { Button } from "../ui/button";
import { SettingResetButton, SettingsSection } from "./settingsLayout";

const ICONS: Readonly<
  Record<
    SidebarIconId,
    {
      readonly name: string;
      readonly Icon: ComponentType<{ className?: string }>;
      /** Why the sidebar may not have it. */
      readonly missing?: string;
    }
  >
> = {
  home: { name: "Home", Icon: HouseIcon },
  automations: { name: "Automations", Icon: TimerIcon },
  inbox: { name: "Inbox", Icon: InboxIcon },
  captains: { name: "Captains", Icon: HatIcon, missing: "no captains" },
  metas: { name: "Metas", Icon: MetasIcon, missing: "Metas isn’t connected" },
  superpins: {
    name: "Superpins",
    Icon: SuperpinIcon,
    missing: "no superpins",
  },
  voice: { name: "Voice", Icon: AudioWaveformIcon },
  settings: { name: "Settings", Icon: SettingsIcon },
  pullRequests: {
    name: "Pull requests",
    Icon: PullRequestGlyph.pullRequest,
    missing: "no connected machine supports them",
  },
  issues: {
    name: "Issues",
    Icon: IssueGlyph.issue,
    missing: "no connected machine supports them",
  },
  usage: { name: "Usage", Icon: ChartNoAxesColumnIcon },
  wrapped: { name: "Wrapped 2026", Icon: GiftIcon },
};
export function SidebarIconsSection() {
  const { arrangement, update, reset } = useSidebarIconArrangement();
  const available = useAvailableSidebarIcons((state) => state.available);
  const [hiddenEntries] = useHiddenNavigationEntries();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const [moved, setMoved] = useState<SidebarIconId | null>(null);
  const list = arrangementList(arrangement);
  const placeOf = (id: SidebarIconId) => {
    const side = arrangement.more.includes(id) ? arrangement.more : arrangement.bar;
    const where = side === arrangement.more ? "in More" : "in the bar";
    return `${ICONS[id].name}, ${side.indexOf(id) + 1} of ${side.length} ${where}`;
  };
  const step = (id: SidebarIconId, by: 1 | -1) => {
    setMoved(id);
    update((current) => {
      const items = arrangementList(current);
      return moveIcon(current, id, items[items.indexOf(id) + by] ?? id);
    });
  };
  const noteOn = (id: SidebarIconId) => {
    if (hiddenEntries.some((entry) => entry === id)) {
      return (
        <>
          Hidden by{" "}
          <Link
            to="/settings/general"
            hash="navigation-entries"
            className="underline underline-offset-2"
          >
            Navigation entries
          </Link>
        </>
      );
    }
    if (!available || available.has(id)) return null;
    const { missing } = ICONS[id];
    return missing ? `Not shown now: ${missing}` : "Not shown now";
  };
  return (
    <SettingsSection
      id="sidebar-icons"
      title="Sidebar icons"
      description="The icons at the bottom of the sidebar. Drag to change their order, or use the arrow keys on a handle. Icons under the line are in the More menu. Saved on this device."
      headerAction={
        isDefaultArrangement(arrangement) ? null : (
          <SettingResetButton
            ariaLabel="Reset the sidebar icons"
            onClick={() => {
              setMoved(null);
              reset();
            }}
          />
        )
      }
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis, restrictToParentElement]}
        onDragEnd={({ active, over }) => {
          if (over && over.id !== active.id) {
            setMoved(active.id as SidebarIconId);
            update((current) => moveIcon(current, String(active.id), String(over.id)));
          }
        }}
      >
        <SortableContext items={[...list]} strategy={verticalListSortingStrategy}>
          <ul aria-label="Sidebar icons, in order" className="p-1.5">
            {list.map((id) =>
              id === MORE_DIVIDER ? (
                <MoreDivider key={id} empty={arrangement.more.length === 0} />
              ) : (
                <IconRow
                  key={id}
                  id={id}
                  note={noteOn(id)}
                  inMore={arrangement.more.includes(id)}
                  place={placeOf(id)}
                  onStep={(by) => step(id, by)}
                  onToggle={() => {
                    setMoved(id);
                    update((current) => toggleInMore(current, id));
                  }}
                />
              ),
            )}
          </ul>
        </SortableContext>
      </DndContext>
      <span role="status" className="sr-only">
        {moved ? placeOf(moved) : null}
      </span>
    </SettingsSection>
  );
}

function MoreDivider({ empty }: { readonly empty: boolean }) {
  const { setNodeRef, transform, transition } = useSortable({
    id: MORE_DIVIDER,
    disabled: { draggable: true },
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="flex h-9 items-center gap-2 px-1.5 text-xs text-muted-foreground"
    >
      <EllipsisIcon aria-hidden className="size-4 shrink-0" />
      <span className="shrink-0 font-medium">More menu</span>
      <span aria-hidden className="h-px flex-1 bg-border" />
      {empty ? <span className="shrink-0">Drag icons under this line</span> : null}
    </li>
  );
}

function IconRow(props: {
  readonly id: SidebarIconId;
  readonly note: ReactNode;
  readonly inMore: boolean;
  readonly place: string;
  readonly onStep: (by: 1 | -1) => void;
  readonly onToggle: () => void;
}) {
  const { name, Icon } = ICONS[props.id];
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "flex min-h-9 items-center gap-2 rounded-md px-1.5 text-sm",
        isDragging && "relative z-10 bg-background shadow-md",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...listeners}
        aria-label={`Reorder ${props.place}`}
        // Not a keyboard drag: the Settings dialog keeps arrow keys from dnd-kit's own sensor.
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          props.onStep(event.key === "ArrowUp" ? -1 : 1);
        }}
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
      >
        <GripVerticalIcon className="size-3.5" />
      </button>
      <span className="grid shrink-0 text-muted-foreground [&>svg]:size-4">
        <Icon />
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 py-1">
        {name}
        {props.note ? <span className="text-xs text-muted-foreground">{props.note}</span> : null}
      </span>
      <Button
        size="xs"
        variant="ghost-muted"
        aria-label={props.inMore ? `Move ${name} back to the bar` : `Move ${name} to More`}
        onClick={props.onToggle}
      >
        {props.inMore ? "Move to bar" : "Move to More"}
      </Button>
    </li>
  );
}
