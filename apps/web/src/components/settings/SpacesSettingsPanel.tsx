/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { describeDifference } from "@tscode/shared/mobile-spaces/spaceEditing";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "~/lib/utils";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useQuietThreadShells } from "~/state/entities";
import { threadIdOfKey } from "../sidebar/spaces/sidebarSpaces.logic";
import { useNeedSnoozes } from "../sidebar/spaces/needSnoozeStore";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import { moveSpaceBy } from "../sidebar/spaces/spaceDots.logic";
import type { SpaceService } from "../sidebar/spaces/spacePublisher.logic";
import { useSavedToken } from "../sidebar/spaces/spacePublisherProfile";
import { followMessages, useSpaceFollow } from "../sidebar/spaces/spaceFollow";
import {
  canEditSpaces,
  answerSpaces,
  describeQuestion,
  putSpacesBack,
  spaceEditingMessages,
  startSpaceEditing,
  stopSpaceEditing,
  syncSpaces,
  useSpaceEditing,
} from "../sidebar/spaces/spaceEditor";
import { refreshFollowedSpaces, stopFollowing } from "../sidebar/spaces/spaceFollower";
import {
  changeSpaceToken,
  describeFailure,
  describeReplacement,
  followSpaces,
  forgetSpaceToken,
  type Replacement,
} from "../sidebar/spaces/spaceSharing";
import { Input } from "../ui/input";
import { SpaceDotChoices } from "../sidebar/spaces/SpaceDotSettings";
import { Button } from "../ui/button";
import { Radio, RadioGroup } from "../ui/radio-group";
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
      <SpaceSharingSection />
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

const MODES = [
  { mode: "off", name: "Off", does: "This Mac keeps its own Spaces. Nothing is sent or received." },
  {
    mode: "follow",
    name: "Follow",
    does: "Changes from your other devices appear here. You can’t change Spaces on this Mac.",
  },
  {
    mode: "edit",
    name: "Edit",
    does: "Changes go both ways, also after working offline. If two devices changed something apart, you choose which copy to keep.",
  },
] as const;
type Mode = (typeof MODES)[number]["mode"];

/** What he is trying to turn on, while it isn't yet. */
interface Attempt {
  readonly to: Mode | "token";
  readonly problem?: string | null;
  readonly replaces?: Replacement;
  /** What he typed before the question. It is saved only after his yes. */
  readonly entered?: SpaceService | undefined;
  readonly asksToken?: boolean;
}

/** Custom (tkstang/spaces-modes): Off, Follow or Edit, with one saved token for all of them. */
function SpaceSharingSection() {
  const localSnoozes = useNeedSnoozes((state) => state.localOnly);
  const following = useSpaceFollow((state) => state.following);
  const editing = useSpaceEditing((state) => state.on);
  const saved = useSavedToken((state) => state.endpoint);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const mode: Mode = editing ? "edit" : following ? "follow" : "off";

  const run = async (action: () => Promise<Attempt | null | void>) => {
    setBusy(true);
    setAttempt((await action()) ?? null);
    setBusy(false);
  };
  const switchTo = async (
    to: Mode,
    entered?: SpaceService,
    agreed?: Replacement,
  ): Promise<Attempt | null> => {
    if (to === "off") {
      await (editing ? stopSpaceEditing() : stopFollowing());
      return null;
    }
    if (!saved && !entered) return { to, asksToken: true };
    if (to === "edit") {
      const failed = await startSpaceEditing(entered);
      const asksToken = !!entered || failed === "readOnly" || failed === "rejected";
      return failed && { to, asksToken, problem: describeFailure(failed) };
    }
    const failed = await followSpaces(entered, agreed);
    if (typeof failed === "object") return failed && { to, replaces: failed, entered };
    return { to, asksToken: !!entered || failed === "rejected", problem: followMessages[failed] };
  };

  if (!window.isSecureContext || !navigator.locks) return null;
  return (
    <SettingsSection
      id="share-spaces"
      title="Share Spaces between your Macs"
      description="Choose what this Mac does. You can switch at any time, and the token stays saved here."
    >
      <div className="grid gap-1 p-2 text-sm">
        <RadioGroup
          aria-label="What this Mac does with shared Spaces"
          value={mode}
          disabled={busy}
          onValueChange={(to) => run(() => switchTo(to as Mode))}
        >
          {MODES.map(({ mode: each, name, does }) =>
            each === "edit" && !canEditSpaces() ? null : (
              <div
                key={each}
                className={cn("grid gap-2 rounded-lg p-2.5", each === mode && "bg-accent/50")}
              >
                <label className="flex cursor-pointer gap-3">
                  <Radio className="mt-0.5" value={each} />
                  <span>
                    <span className="block font-medium">{name}</span>
                    <span className="text-muted-foreground">{does}</span>
                  </span>
                </label>
                <div className="grid gap-2 pl-7 empty:hidden">
                  {each !== mode ? null : each === "follow" ? (
                    <FollowingStatus busy={busy} />
                  ) : each === "edit" ? (
                    <EditingStatus busy={busy} run={run} />
                  ) : null}
                  {attempt?.to !== each ? null : attempt.replaces ? (
                    <ReplaceQuestion
                      replaces={attempt.replaces}
                      busy={busy}
                      onAgree={(agreed) => run(() => switchTo("follow", attempt.entered, agreed))}
                      onCancel={() => setAttempt(null)}
                    />
                  ) : attempt.problem && !attempt.asksToken ? (
                    <p role="alert">
                      {stillOn[mode]} {attempt.problem}
                    </p>
                  ) : null}
                </div>
              </div>
            ),
          )}
        </RadioGroup>
        {localSnoozes && (
          <p className="px-2.5 py-1 text-muted-foreground">
            Space snoozes and requests put aside with Snooze all needs you stay on this device until
            the sync service supports them. Switchboard shares question snoozes separately.
          </p>
        )}
        <details className="px-2.5 py-1 text-muted-foreground">
          <summary className="cursor-pointer">What is shared</summary>
          <p className="pt-1">
            Your Spaces, project grouping, hidden items and rules, the Automations Space setting,
            groups inside groups and superpins. Temporary Spaces, the open Space and the other
            options on this page stay this Mac’s. A Mac that never had Spaces takes over the shared
            ones when you choose Edit. Thread nests, icons and snoozes for Spaces and individual
            needs merge separately when the service supports them.
          </p>
        </details>
        <div className="border-t px-2.5 pt-3 pb-1.5">
          {attempt?.asksToken ? (
            <ServiceForm
              to={attempt.to}
              // Another service has other Spaces, so its address only changes while this Mac is off.
              fixed={mode === "off" ? null : saved}
              saved={saved}
              problem={attempt.problem}
              note={attempt.to === "token" ? null : stillOn[mode]}
              busy={busy}
              onCancel={() => setAttempt(null)}
              onSubmit={(entered) =>
                run(async () => {
                  const { to } = attempt;
                  if (to !== "token") return switchTo(to, entered);
                  const problem = await changeSpaceToken(entered);
                  return problem === null ? null : { to, asksToken: true, problem };
                })
              }
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-muted-foreground">
                {saved ? (
                  <>
                    <span className="font-medium text-foreground">
                      {editing ? "Write token saved" : "Token saved"}
                    </span>{" "}
                    · {saved.replace(/^https?:\/\//, "")}
                  </>
                ) : (
                  "No token saved"
                )}
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setAttempt({ to: "token", asksToken: true })}
              >
                {saved ? "Change" : "Add token"}
              </Button>
              {saved ? (
                <Button
                  size="sm"
                  variant="ghost-destructive"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const problem = await forgetSpaceToken();
                      return problem === null ? null : { to: "token", problem };
                    })
                  }
                >
                  Forget token
                </Button>
              ) : null}
              {attempt?.to === "token" ? <p role="alert">{attempt.problem}</p> : null}
            </div>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

const stillOn: Record<Mode, string> = {
  off: "Still off.",
  follow: "Still following.",
  edit: "Still editing.",
};

function FollowingStatus({ busy }: { readonly busy: boolean }) {
  const status = useSpaceFollow((state) => state.status);
  const last = ["unavailable", "rejected", "damaged"].includes(status);
  return (
    <>
      <p role="status" className={status === "current" ? "text-success-foreground" : undefined}>
        {followMessages[status]}
        {last ? " Showing the last copy, and trying again by itself." : null}
      </p>
      <div>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || status === "loading"}
          onClick={() => void refreshFollowedSpaces()}
        >
          Check now
        </Button>
      </div>
    </>
  );
}

function EditingStatus({
  busy,
  run,
}: {
  readonly busy: boolean;
  readonly run: (action: () => Promise<void>) => Promise<void>;
}) {
  const { status, question, aside, left } = useSpaceEditing();
  const asked = question && describeQuestion(question);
  return (
    <>
      <p role="status" className={status === "shared" ? "text-success-foreground" : undefined}>
        {spaceEditingMessages[status]}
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
                disabled={busy}
                onClick={() => run(() => answerSpaces(side, question))}
              >
                {asked[side]}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {aside && status === "shared" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-muted-foreground">
            The copy you didn’t keep last time is still on this Mac.{" "}
            {describeDifference(aside.mine, aside.theirs)} Using it replaces the whole shared copy.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run(() => putSpacesBack(aside))}
          >
            Use it after all
          </Button>
        </div>
      ) : null}
      {left ? <p role="alert">Editing stays on. {left}</p> : null}
      <div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(syncSpaces)}>
          Check now
        </Button>
      </div>
    </>
  );
}

function ReplaceQuestion(props: {
  readonly replaces: Replacement;
  readonly busy: boolean;
  readonly onAgree: (agreed: Replacement) => void;
  readonly onCancel: () => void;
}) {
  const { title, text } = describeReplacement(props.replaces);
  return (
    <div role="group" aria-label={title} className="grid gap-2">
      <p>
        <span className="font-medium">{title}</span> {text}
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={props.busy} onClick={props.onCancel}>
          Keep this Mac’s
        </Button>
        <Button
          size="sm"
          variant="destructive-outline"
          disabled={props.busy}
          onClick={() => props.onAgree(props.replaces)}
        >
          Replace and follow
        </Button>
      </div>
    </div>
  );
}

const formTexts = {
  token: { about: "Follow works with the read token. Edit needs the write token.", submit: "Save" },
  follow: { about: "Follow needs a token. The read token is enough.", submit: "Start following" },
  edit: { about: "Edit needs the write token.", submit: "Start editing" },
};

function ServiceForm(props: {
  readonly to: Attempt["to"];
  readonly saved: string | null;
  readonly fixed: string | null;
  readonly note: string | null;
  readonly problem: string | null | undefined;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onSubmit: (entered: SpaceService) => void;
}) {
  const { about, submit } = formTexts[props.to === "off" ? "token" : props.to];
  return (
    <form
      autoComplete="off"
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        props.onSubmit({
          endpoint: props.fixed ?? String(data.get("endpoint") ?? ""),
          token: String(data.get("token") ?? "").trim(),
        });
      }}
    >
      {props.problem ? (
        <p role="alert">
          {props.note} {props.problem}
        </p>
      ) : (
        <p className="text-muted-foreground">{about}</p>
      )}
      {props.fixed ? null : (
        <label className="grid gap-1">
          Endpoint URL ending in /spaces
          <Input
            name="endpoint"
            type="url"
            required
            defaultValue={props.saved ?? ""}
            spellCheck={false}
            autoCapitalize="none"
            font="mono"
          />
        </label>
      )}
      <label className="grid gap-1">
        {props.to === "edit" ? "Write token" : "Token"}
        <Input
          name="token"
          type="password"
          required
          autoComplete="new-password"
          spellCheck={false}
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={props.busy}>
          {submit}
        </Button>
        <Button size="sm" variant="outline" disabled={props.busy} onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
