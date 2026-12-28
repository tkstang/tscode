/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { describeDifference } from "@tscode/shared/mobile-spaces/spaceEditing";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useQuietThreadShells } from "~/state/entities";
import { threadIdOfKey } from "../sidebar/spaces/sidebarSpaces.logic";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import { moveSpaceBy } from "../sidebar/spaces/spaceDots.logic";
import {
  configureSpacePublisher,
  republishSpaces,
  usePublisherStatus,
} from "../sidebar/spaces/spacePublisher";
import { useSpaceFollow } from "../sidebar/spaces/spaceFollow";
import {
  canEditSpaces,
  answerSpaces,
  describeQuestion,
  putSpacesBack,
  replaceSpaceToken,
  spaceEditingMessages,
  startSpaceEditing,
  stopSpaceEditing,
  syncSpaces,
  useSpaceEditing,
} from "../sidebar/spaces/spaceEditor";
import { configureSpaceFollower, refreshFollowedSpaces } from "../sidebar/spaces/spaceFollower";
import { Input } from "../ui/input";
import { SpaceDotChoices } from "../sidebar/spaces/SpaceDotSettings";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

const inputStyle =
  "h-8 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring";

export function SpacesSettingsPanel() {
  const projectGroups = useSidebarProjectGroups();
  const projects = pickableProjectGroups(projectGroups);
  const threads = useQuietThreadShells();
  const groups = new Map<string, string>();
  const threadTitles = new Map<string, string>();
  for (const thread of threads) {
    if (thread.group && thread.archivedAt === null) groups.set(thread.group.id, thread.group.name);
    // By thread id: a listed thread is found on whichever machine it loaded from.
    threadTitles.set(thread.id, thread.title);
  }
  return (
    <SettingsPageContainer>
      <SpacesEditor
        projects={new Map(projects.map((p) => [p.projectKey, p.displayName]))}
        groups={groups}
        threadTitles={threadTitles}
      />
      <SpaceDotsSection />
      <AutomationsSpaceSection />
      <SpaceSwitchingSection />
      <SpacePublisherSection />
      <SpaceFollowerSection />
      <SpaceEditingSection />
    </SettingsPageContainer>
  );
}

function SpacesEditor({
  projects,
  groups,
  threadTitles,
}: {
  projects: ReadonlyMap<string, string>;
  groups: ReadonlyMap<string, string>;
  threadTitles: ReadonlyMap<string, string>;
}) {
  const store = useSidebarSpacesStore();
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const active = store.spaces.find((space) => space.id === selected) ?? store.spaces[0];
  return (
    <>
      <SettingsSection
        id="spaces"
        title="Spaces"
        description="Choose what appears in the sidebar on this device. Dots, swipes and keyboard shortcuts follow this order. All stays first and temporary Spaces last."
      >
        <div className="flex flex-col gap-1 p-2">
          {store.spaces.map((space) => (
            <div
              key={space.id}
              className={`flex items-center gap-1 rounded-md px-1 ${active === space ? "bg-accent" : "hover:bg-muted"}`}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-2 text-sm"
                aria-pressed={active === space}
                onClick={() => setSelected(space.id)}
              >
                <span className="truncate font-medium">{space.name}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {space.temporary ? "Temporary · " : ""}
                  {space.rest
                    ? "Everything else"
                    : `${space.projectKeys.length} ${space.projectKeys.length === 1 ? "project" : "projects"} · ${space.groupIds?.length ?? 0} ${space.groupIds?.length === 1 ? "group" : "groups"}${space.threadKeys?.length ? ` · ${space.threadKeys.length} ${space.threadKeys.length === 1 ? "thread" : "threads"}` : ""}`}
                </span>
              </button>
              <Button
                variant="ghost-muted"
                size="icon-sm"
                disabled={moveSpaceBy(store.spaces, space.id, -1) === null}
                aria-label={`Move ${space.name} up`}
                onClick={() => {
                  setSelected(space.id);
                  store.moveSpace(space.id, -1);
                }}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost-muted"
                size="icon-sm"
                disabled={moveSpaceBy(store.spaces, space.id, 1) === null}
                aria-label={`Move ${space.name} down`}
                onClick={() => {
                  setSelected(space.id);
                  store.moveSpace(space.id, 1);
                }}
              >
                <ArrowDownIcon />
              </Button>
            </div>
          ))}
          <form
            className="flex gap-2 p-1"
            onSubmit={(event) => {
              event.preventDefault();
              const id = store.addSpace(draft, []);
              if (id) {
                setSelected(id);
                setDraft("");
              }
            }}
          >
            <input
              className={inputStyle + " flex-1"}
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              aria-label="New Space name"
              placeholder="New Space name"
            />
            <Button type="submit" size="sm" disabled={!draft.trim()}>
              <PlusIcon />
              Add Space
            </Button>
          </form>
          {!store.spaces.some((space) => space.rest) && (
            <div className="flex flex-wrap items-center gap-2 px-1 py-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const id = store.addUnspaced();
                  if (id !== null) setSelected(id);
                }}
              >
                <PlusIcon />
                Add Unspaced
              </Button>
              <span className="text-xs text-muted-foreground">
                Automatically lists threads outside all your other Spaces.
              </span>
            </div>
          )}
        </div>
      </SettingsSection>
      {active && (
        <SpaceEditor
          key={active.id}
          id={active.id}
          projects={projects}
          groups={groups}
          threadTitles={threadTitles}
        />
      )}
    </>
  );
}

function SpaceEditor({
  id,
  projects,
  groups,
  threadTitles,
}: {
  id: string;
  projects: ReadonlyMap<string, string>;
  groups: ReadonlyMap<string, string>;
  threadTitles: ReadonlyMap<string, string>;
}) {
  const store = useSidebarSpacesStore();
  const space = store.spaces.find((s) => s.id === id);
  const [filter, setFilter] = useState("");
  const [confirm, setConfirm] = useState(false);
  if (!space) return null;
  const choices = (
    title: string,
    field: "projectKeys" | "groupIds",
    available: ReadonlyMap<string, string>,
  ) => {
    const selected = new Set(space[field]);
    const keys = [...new Set([...available.keys(), ...selected])];
    const labelFor = (key: string) => available.get(key) ?? `Unavailable · ${key}`;
    const matching = keys
      .filter((key) => labelFor(key).toLowerCase().includes(filter.trim().toLowerCase()))
      .sort((a, b) => labelFor(a).localeCompare(labelFor(b)));
    return (
      <fieldset className="min-w-0">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">
          {title} · {selected.size}
        </legend>
        <div className="max-h-60 overflow-y-auto">
          {matching.length === 0 && (
            <p className="py-2 text-xs text-muted-foreground">
              {filter ? "No matches" : "None available"}
            </p>
          )}
          {matching.map((key) => (
            <label
              key={key}
              className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-accent"
            >
              <input
                type="checkbox"
                className="size-3.5 shrink-0 accent-primary"
                checked={selected.has(key)}
                onChange={() => store.toggleMember(id, field, key)}
              />
              <span className="break-all">{labelFor(key)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  };
  return (
    <SettingsSection
      title="Edit Space"
      description={
        space.rest
          ? "Lists threads whose project and group are both outside your other Spaces. Membership updates automatically."
          : "Choose whole projects or individual thread groups. New threads in either appear automatically. Add a single thread from its right-click menu."
      }
    >
      <div className="flex flex-col gap-4 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            key={space.name}
            className={inputStyle + " flex-1"}
            aria-label="Space name"
            defaultValue={space.name}
            onBlur={(event) => {
              const input = event.currentTarget;
              input.value = input.value.trim() || space.name;
              store.renameSpace(id, input.value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") {
                e.stopPropagation();
                e.currentTarget.value = space.name;
              }
              if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
            }}
          />
          {confirm ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="destructive" onClick={() => store.removeSpace(id)}>
                Delete Space
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost-destructive" onClick={() => setConfirm(true)}>
              <Trash2Icon />
              Delete
            </Button>
          )}
        </div>
        {!space.rest && (
          <>
            <input
              type="search"
              className={inputStyle}
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
              aria-label="Find projects or groups"
              placeholder="Find projects or groups"
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {choices("Projects", "projectKeys", projects)}
              {choices("Thread groups", "groupIds", groups)}
            </div>
            {space.threadKeys?.length ? (
              <ThreadMembers
                spaceId={id}
                spaceName={space.name}
                threadKeys={space.threadKeys}
                threadTitles={threadTitles}
              />
            ) : null}
          </>
        )}
      </div>
    </SettingsSection>
  );
}

/** Threads the Space lists directly; one that no longer loads reads as unavailable. */
function ThreadMembers(props: {
  spaceId: string;
  spaceName: string;
  threadKeys: readonly string[];
  threadTitles: ReadonlyMap<string, string>;
}) {
  const toggleMember = useSidebarSpacesStore((state) => state.toggleMember);
  return (
    <section className="min-w-0">
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">
        Threads · {props.threadKeys.length}
      </h3>
      <ul>
        {props.threadKeys.map((key) => {
          const label = props.threadTitles.get(threadIdOfKey(key)) ?? `Unavailable · ${key}`;
          return (
            <li
              key={key}
              className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-accent"
            >
              <span className="min-w-0 flex-1 break-all">{label}</span>
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={`Remove ${label} from ${props.spaceName}`}
                onClick={() => toggleMember(props.spaceId, "threadKeys", key)}
              >
                <XIcon />
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Custom (tkstang/space-dots): also under Dots in the sidebar's Space drop-down. */
function SpaceDotsSection() {
  return (
    <SettingsSection
      id="space-dots"
      title="Dots"
      description="The row of dots at the bottom of the sidebar, one for each Space. Indigo means something there needs you."
    >
      <div className="p-3">
        <SpaceDotChoices />
      </div>
    </SettingsSection>
  );
}

function AutomationsSpaceSection() {
  const enabled = useSidebarSpacesStore((state) => state.automationsSpaceEnabled);
  const setEnabled = useSidebarSpacesStore((state) => state.setAutomationsSpaceEnabled);
  return (
    <SettingsSection
      id="automations-space"
      title="Automations Space"
      description="A dot after your permanent Spaces that lists every automation, whatever the Filters and hidden rules say."
    >
      <label className="flex items-center justify-between gap-3 p-3 text-sm">
        Show the Automations Space
        <Switch checked={enabled} onCheckedChange={(checked) => setEnabled(checked === true)} />
      </label>
    </SettingsSection>
  );
}

function SpaceSwitchingSection() {
  const enabled = useSidebarSpacesStore((state) => state.swipeEnabled);
  const setEnabled = useSidebarSpacesStore((state) => state.setSwipeEnabled);
  return (
    <SettingsSection
      id="space-switching"
      title="Switching Spaces"
      description="Swipe sideways over the sidebar to move between Spaces. Ctrl+Alt+arrows and Ctrl+Alt+0–9 work either way."
    >
      <label className="flex items-center justify-between gap-3 p-3 text-sm">
        Swipe to switch Spaces
        <Switch checked={enabled} onCheckedChange={(checked) => setEnabled(checked === true)} />
      </label>
    </SettingsSection>
  );
}

const publishingMessages = {
  off: "Publishing is off.",
  waiting: "Waiting for settings to load.",
  incomplete:
    "Publishing paused. Reload this window and check your saved Spaces and filters. If they look right, edit a Space to save them again.",
  empty: "Publishing paused. Add a permanent Space to publish from this profile.",
  publishing: "Publishing…",
  published: "Published. Changes will be sent automatically.",
  unavailable: "Can’t reach the endpoint. Retrying automatically.",
  rejected: "The endpoint rejected the update. Check its address, permissions and write token.",
  storage: "Can’t access publishing settings on this device.",
  invalid:
    "Enter an HTTPS URL ending in /spaces without credentials, query or fragment, and a valid write token. HTTP is allowed on loopback only.",
  oversized:
    "This update exceeds the 1 MiB snapshot limit. Reduce the saved Spaces or filter rules.",
  unsupported: "Use the desktop app or a secure browser with Web Locks to publish.",
};

function SpacePublisherSection() {
  const following = useSpaceFollow((state) => state.following);
  const editing = useSpaceEditing((state) => state.on);
  const { enabled, status } = usePublisherStatus();
  const [saving, setSaving] = useState(false);
  return (
    <SettingsSection
      id="publish-spaces"
      title="Publish Spaces"
      description="Use one profile to send permanent Spaces and their members, project paths, grouping settings, hidden items and rules, the Automations Space setting, group nesting and superpins to a trusted endpoint. This profile saves the write token. Stopping leaves the last published copy in place."
    >
      <div className="grid gap-3 p-3 text-sm">
        <p role="status" className="text-muted-foreground">
          {following
            ? "Not available while this Mac follows another one."
            : editing
              ? "Not needed while you edit the shared Spaces on this Mac."
              : publishingMessages[status]}
        </p>
        {enabled ? (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={saving || status === "publishing"}
              onClick={republishSpaces}
            >
              Publish now
            </Button>
            <Button
              size="sm"
              variant="ghost-destructive"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                await configureSpacePublisher(null);
                setSaving(false);
              }}
            >
              Stop and forget token
            </Button>
          </div>
        ) : status !== "unsupported" ? (
          following || editing ? null : (
            <ServiceForm
              tokenLabel="Write token"
              submitLabel="Start publishing"
              onSubmit={configureSpacePublisher}
            />
          )
        ) : null}
      </div>
    </SettingsSection>
  );
}

const followMessages = {
  off: "This Mac keeps its own Spaces.",
  waiting: "Waiting for settings to load.",
  loading: "Getting the Spaces…",
  current: "Up to date. Checks every minute while this window is visible.",
  empty: "Nothing is published there yet. This Mac’s Spaces stay as they are until then.",
  unavailable: "Can’t reach the endpoint. Showing the last copy and retrying automatically.",
  rejected: "The endpoint refused. Check its address and the read token. Showing the last copy.",
  damaged: "The published copy can’t be read by this version. Showing the last good copy.",
  storage: "Can’t access the settings for following on this device.",
  invalid:
    "Enter an HTTPS URL ending in /spaces without credentials, query or fragment, and a valid read token. HTTP is allowed on loopback only.",
};

/** Custom (tkstang/follow-spaces): this Mac shows the Spaces another one publishes. */
function SpaceFollowerSection() {
  const { following, status } = useSpaceFollow();
  const publishing = usePublisherStatus((state) => state.enabled);
  const unsupported = usePublisherStatus((state) => state.status === "unsupported");
  const [saving, setSaving] = useState(false);
  const editing = useSpaceEditing((state) => state.on);
  if (publishing || editing || unsupported) return null;
  return (
    <SettingsSection
      id="follow-spaces"
      title="Follow another Mac"
      description="Show the Spaces, project grouping, hidden items and rules, groups inside groups and superpins that another Mac publishes. They replace this Mac’s own, and you change them on that Mac. Temporary Spaces, the open Space and the other options on this page stay this Mac’s. Stopping keeps the last copy here."
    >
      <div className="grid gap-3 p-3 text-sm">
        <p role="status" className="text-muted-foreground">
          {followMessages[status]}
        </p>
        {following ? (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={saving || status === "loading"}
              onClick={refreshFollowedSpaces}
            >
              Check now
            </Button>
            <Button
              size="sm"
              variant="ghost-destructive"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                await configureSpaceFollower(null);
                setSaving(false);
              }}
            >
              Stop and forget token
            </Button>
          </div>
        ) : (
          <ServiceForm
            tokenLabel="Read token"
            submitLabel="Start following"
            onSubmit={configureSpaceFollower}
          />
        )}
      </div>
    </SettingsSection>
  );
}

/** Custom (tkstang/edit-spaces): this Mac and others change the same Spaces. */
function SpaceEditingSection() {
  const { on, status, question, aside, left } = useSpaceEditing();
  const asked = question && describeQuestion(question);
  const following = useSpaceFollow((state) => state.following);
  const publishing = usePublisherStatus((state) => state.enabled);
  const [saving, setSaving] = useState(false);
  if (!canEditSpaces()) return null;
  const run = async (action: () => Promise<void>) => {
    setSaving(true);
    await action();
    setSaving(false);
  };
  const failed = !on && !["off", "tokenLeft", "checking"].includes(status);
  return (
    <SettingsSection
      id="edit-spaces"
      title="Edit Spaces on this Mac"
      description="Share your Spaces, project grouping, hidden items and rules, the Automations Space setting, groups inside groups and superpins with your other Macs, and change them on any of them, also offline. If two Macs changed them apart, you choose which copy to keep. A Mac without Spaces takes over the shared ones, and they replace all of this on it. Temporary Spaces, the open Space and the other options on this page stay this Mac’s."
    >
      <div className="grid gap-3 p-3 text-sm">
        <p role="status" className="text-muted-foreground">
          {publishing || following
            ? `Stop ${publishing ? "publishing" : "following"} on this Mac first.`
            : `${failed ? "Still off. " : ""}${spaceEditingMessages[status]}`}
        </p>
        {asked ? (
          <div role="group" aria-label={asked.title} className="grid gap-2">
            <p>
              {asked.title}. {asked.text}
            </p>
            <div className="flex gap-2">
              {(["theirs", "mine"] as const).map((side) => (
                <Button
                  key={side}
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => run(() => answerSpaces(side, question))}
                >
                  {asked[side]}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {on && aside && status === "shared" ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 text-muted-foreground">
              The copy you didn’t keep last time is still on this Mac.{" "}
              {describeDifference(aside.mine, aside.theirs)} Using it replaces the whole shared
              copy.
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => run(() => putSpacesBack(aside))}
            >
              Use it after all
            </Button>
          </div>
        ) : null}
        {left ? <p role="alert">Editing stays on. {left}</p> : null}
        {on ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={saving} onClick={() => run(syncSpaces)}>
              Check now
            </Button>
            <Button
              size="sm"
              variant="ghost-destructive"
              disabled={saving}
              onClick={() => run(stopSpaceEditing)}
            >
              Turn off and forget token
            </Button>
          </div>
        ) : publishing || following ? null : (
          <ServiceForm
            tokenLabel="Write token"
            submitLabel="Turn on editing"
            onSubmit={startSpaceEditing}
          />
        )}
        {on && (status === "rejected" || status === "readOnly") ? (
          <ServiceForm
            tokenOnly
            tokenLabel="New write token"
            submitLabel="Save"
            onSubmit={({ token }) => replaceSpaceToken(token)}
          />
        ) : null}
      </div>
    </SettingsSection>
  );
}

function ServiceForm(props: {
  readonly tokenLabel: string;
  readonly submitLabel: string;
  /** Asks only for a new token. */
  readonly tokenOnly?: boolean;
  readonly onSubmit: (config: { endpoint: string; token: string }) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <form
      autoComplete="off"
      className="grid gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setSaving(true);
        await props.onSubmit({
          endpoint: String(data.get("endpoint") ?? ""),
          token: String(data.get("token") ?? "").trim(),
        });
        setSaving(false);
      }}
    >
      {props.tokenOnly ? null : (
        <label className="grid gap-1">
          Endpoint URL ending in /spaces
          <Input
            name="endpoint"
            type="url"
            required
            spellCheck={false}
            autoCapitalize="none"
            font="mono"
          />
        </label>
      )}
      <label className="grid gap-1">
        {props.tokenLabel}
        <Input
          name="token"
          type="password"
          required
          autoComplete="new-password"
          spellCheck={false}
        />
      </label>
      <div>
        <Button type="submit" size="sm" disabled={saving}>
          {props.submitLabel}
        </Button>
      </div>
    </form>
  );
}
