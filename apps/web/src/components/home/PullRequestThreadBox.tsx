/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
// Custom (tkstang/home-pull-requests): the box under Home's pull requests that starts one thread
// for the ones selected.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerProvider } from "@t3tools/contracts/server";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useMessages } from "gt-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";

import { usePullRequestLinking } from "../../hooks/usePullRequestLinking";
import { useScratchProject } from "../../hooks/useScratchProject";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironmentMachine, useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentsWithScope } from "../../state/session";
import { ComposerSelectControl } from "../chat/ComposerControl";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { useProviderWorkspaceSnapshotRefresh } from "../chat/useProviderWorkspaceSnapshotRefresh";
import { TargetChip } from "../sidebar/bulk/BulkSendDialog";
import { knownSkills, skillsNamed } from "../sidebar/bulk/bulkSend.logic";
import { searchSkills, useSkillCompletion } from "../sidebar/bulk/skillCompletion";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useHome } from "./HomePage";
import {
  boxText,
  pullRequestMessage,
  pullRequestThreadTitle,
  QUICK_OPTIONS,
  quickOptionOf,
  withQuickOption,
  withSkillTrigger,
} from "./homePullRequestMessage.logic";
import { withHost } from "./homePullRequestFilter.logic";
import { type PullRequestRow, pullRequestRef, pullRequestRefOfKey } from "./homePullRequests.logic";
import {
  chooseMachine,
  chooseModel,
  offersModel,
  pullRequestStartSteps,
  resolveThreadModel,
  usePullRequestThreadChoice,
} from "./homePullRequestStart";
import {
  dismissGonePullRequest,
  linkStartedThread,
  pinMachine,
  pinModel,
  showPullRequestMessage,
  type StartAttempt,
  startPullRequestThread,
  useHomePullRequestsStore,
  writePullRequestMessage,
} from "./homePullRequestsStore";

const NO_PROVIDERS: ReadonlyArray<ServerProvider> = [];

interface BoxProps {
  /** The selected rows, in the order the page lists them. */
  readonly rows: ReadonlyArray<PullRequestRow>;
  /** Custom (tkstang/pull-request-filter): the keys of what the page's filter leaves out. */
  readonly hidden: ReadonlySet<string>;
  readonly onLeaveOut: (key: string) => void;
  readonly onCancel: () => void;
  /** Escape in the message goes back to the rows. */
  readonly onLeave: () => void;
}

/** The machines that can run a thread without a project, and the one the box is on. */
function useMachines() {
  const { environments } = useEnvironments();
  const { scratchWorkspaceRootFor, scratchEnvironmentId, openScratchProject } = useScratchProject();
  const operable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const last = usePullRequestThreadChoice((choice) => choice.environmentId);
  const pinned = useHomePullRequestsStore((state) => state.machine);
  const ready = environments.filter(
    ({ environmentId }) =>
      operable.has(environmentId) && scratchWorkspaceRootFor(environmentId) !== null,
  );
  const preferred = scratchEnvironmentId(null);
  // The last choice stays while it is away: the thread must not start somewhere else unseen.
  const chosen =
    environments.find((entry) => entry.environmentId === pinned) ??
    // Nor when the one the box is on was removed meanwhile: that takes a new choice.
    (pinned !== null
      ? null
      : (environments.find((entry) => entry.environmentId === last && entry.entry.enabled) ??
        ready.find((entry) => entry.environmentId === preferred) ??
        ready[0] ??
        null));
  return {
    chosen,
    ready: chosen !== null && ready.includes(chosen),
    choices: environments.filter((entry) => entry === chosen || ready.includes(entry)),
    scratchRoot: chosen === null ? null : scratchWorkspaceRootFor(chosen.environmentId),
    openScratchProject,
  };
}

export function PullRequestThreadBox(props: BoxProps) {
  const machines = useMachines();
  const { chosen } = machines;
  const pinned = useHomePullRequestsStore((state) => state.machine);
  const chosenId = chosen?.environmentId ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- machines connect on their own; the one the box opened on is kept so a later one can't take its place
  useEffect(() => {
    if (pinned === null && chosenId !== null) pinMachine(chosenId);
  }, [pinned, chosenId]);
  return (
    <div className="pointer-events-none sticky bottom-4 z-10 mt-auto flex justify-center">
      <section
        aria-label="Start a thread for the selected pull requests"
        data-pull-request-box
        className="pointer-events-auto flex w-full max-w-190 flex-col gap-2.5 rounded-2xl border bg-popover p-3 text-sm text-popover-foreground shadow-lg has-[textarea:focus]:border-ring"
      >
        {chosen === null ? (
          <>
            <Chips {...props} locked={false} />
            <div className="flex items-center gap-2">
              <p role="status" className="me-auto text-xs text-muted-foreground">
                {pinned === null
                  ? "No connected machine can start a thread without a project."
                  : "The machine you chose was removed. Cancel, and select the pull requests again."}
              </p>
              <Button size="sm" variant="ghost-muted" onClick={props.onCancel}>
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <ThreadForm
            {...props}
            machines={machines}
            machine={{ environmentId: chosen.environmentId, label: chosen.label }}
          />
        )}
      </section>
    </div>
  );
}

function Chips(props: BoxProps & { readonly locked: boolean }) {
  const gone = useHomePullRequestsStore((state) => state.gone);
  const unconfirmed = useHomePullRequestsStore((state) => state.unconfirmed);
  const { hidden } = props;
  // Named in full, since no row on the page tells two of the same name apart.
  const nameOf = (key: string, ref: string) =>
    hidden.has(key) ? withHost(key.slice(key.indexOf("/") + 1), key) : ref;
  const noteOf = (key: string) => (hidden.has(key) ? "hidden by the filter" : null);
  // An unconfirmed start is still for what it was sent for, listed or not.
  const chips = (
    unconfirmed !== null
      ? unconfirmed.pullRequests.map(({ key, ref }) => ({
          key,
          ref: nameOf(key, ref),
          note: noteOf(key),
          receives: true,
          onLeaveOut: null,
        }))
      : [
          ...props.rows.map(({ item, working }) => ({
            key: item.key,
            ref: nameOf(item.key, pullRequestRef(item)),
            note: working ? "a thread is on it" : noteOf(item.key),
            receives: !working,
            onLeaveOut: () => props.onLeaveOut(item.key),
          })),
          ...gone.map((key) => ({
            key,
            ref: pullRequestRefOfKey(key),
            note: "no longer listed",
            receives: false,
            onLeaveOut: () => dismissGonePullRequest(key),
          })),
        ]
  )
    // Hidden ones first, since nothing else on the page says that they are selected.
    .toSorted((a, b) => Number(hidden.has(b.key)) - Number(hidden.has(a.key)));
  return (
    <div className="flex items-start gap-2">
      <span className="shrink-0 pt-0.5 font-medium">New thread for</span>
      <ul
        aria-label="Selected pull requests"
        className="flex max-h-24 min-w-0 flex-wrap gap-1.5 overflow-y-auto"
      >
        {chips.map((chip) => (
          <TargetChip
            key={chip.key}
            title={chip.ref}
            note={chip.note}
            failed={false}
            receives={chip.receives}
            onLeaveOut={props.locked ? null : chip.onLeaveOut}
          />
        ))}
      </ul>
    </div>
  );
}

function ThreadForm(
  props: BoxProps & {
    readonly machines: ReturnType<typeof useMachines>;
    readonly machine: { readonly environmentId: EnvironmentId; readonly label: string };
  },
) {
  const { machine, machines } = props;
  const { environmentId } = machine;
  const messages = useMessages();
  const home = useHome();
  const formRef = useRef<HTMLDivElement>(null);
  const draft = useHomePullRequestsStore();
  const { changeLink } = usePullRequestLinking(environmentId);

  const machineKind = useEnvironmentMachine(environmentId);

  const { scratchRoot } = machines;
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? NO_PROVIDERS;
  const project =
    useProjects().find(
      (entry) => entry.environmentId === environmentId && entry.workspaceRoot === scratchRoot,
    ) ?? null;
  const remembered = usePullRequestThreadChoice((choice) => choice.models[environmentId]);
  const source = { providers, settings, project };
  const pinned = draft.models[environmentId];
  // A machine that isn't ready has no settings yet, and the defaults would name a wrong model.
  const opening =
    pinned === undefined && machines.ready
      ? resolveThreadModel({ ...source, remembered, nowMs: home.nowMs })
      : null;
  const selection = pinned ?? opening;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- providers and their limits change on their own; the model the box opened with is kept so none of that changes it
  useEffect(() => {
    if (opening !== null) pinModel(environmentId, opening);
  }, [environmentId, opening]);
  const offered = selection !== null && machines.ready && offersModel(source, selection);
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const entry = entries.find((candidate) => candidate.instanceId === selection?.instanceId);

  const provider = providers.find((candidate) => candidate.instanceId === selection?.instanceId);
  const { scanning } = useProviderWorkspaceSnapshotRefresh({
    environmentId,
    gitCwd: machines.ready ? scratchRoot : null,
    instanceId: selection?.instanceId,
  });
  const known = knownSkills({ connected: machines.ready, provider, cwd: scratchRoot });

  const starting = draft.status === "starting";
  const locked = starting || draft.status === "unknown";
  const chosen = props.rows.filter((row) => !row.working);
  const text = boxText(draft.text, chosen);
  const completion = useSkillCompletion({
    text,
    disabled: locked,
    find: (query) => searchSkills(known ?? [], query).map((skill) => ({ skill, note: null })),
    holdsEnter: true,
    onPick: (name, next) => writePullRequestMessage(next, name),
    field: () => formRef.current?.querySelector("textarea"),
  });

  const lacking = skillsNamed(
    text,
    [...QUICK_OPTIONS.flatMap(({ skill }) => skill ?? []), ...draft.pickedSkills].map((name) => ({
      name,
    })),
  ).find((name) => !known?.some((skill) => skill.name === name));
  const modelName =
    entry?.models.find((model) => model.slug === selection?.model)?.name ?? selection?.model;
  const providerName = `${entry?.displayName ?? "This model"} on ${machine.label}`;
  const obstacle = !machines.ready
    ? `${machine.label} isn’t ready. Choose another machine, or wait for it to connect.`
    : selection === null
      ? `${machine.label} has no model to start with.`
      : !offered
        ? `${modelName} isn’t offered on ${machine.label} any more. Choose another model.`
        : lacking !== undefined && known !== null
          ? `${providerName} doesn’t have $${lacking}.`
          : lacking !== undefined && scanning
            ? `Still loading the skills of ${providerName}.`
            : null;
  const status =
    draft.status === "unknown"
      ? "T3 didn’t confirm the start, so the thread may be running. Trying again can’t start a second one."
      : draft.status === "taken"
        ? `Nothing was started: another thread began on ${draft.taken.join(", ")}. Your message is still here.`
        : chosen.length === 0 && draft.gone.length > 0
          ? "Nothing here can start a thread now. Select other pull requests for a new message."
          : (obstacle ??
            (draft.status === "failed"
              ? "The thread didn’t start. Your message is still here."
              : lacking !== undefined
                ? `T3 can’t tell whether ${providerName} has $${lacking}.`
                : ""));
  const canStart =
    draft.status === "unknown" ||
    (!starting && obstacle === null && chosen.length > 0 && text.trim() !== "");

  const steps = pullRequestStartSteps({
    listedThreads: home.threads,
    messages,
    openScratchProject: machines.openScratchProject,
    link: (thread, url) => changeLink(thread, url, true),
  });
  const linkAll = async (attempt: StartAttempt, pullRequests: StartAttempt["pullRequests"]) => {
    const failed = await linkStartedThread(attempt, steps.link, pullRequests);
    if (failed.length === 0) return;
    const id = toastManager.add(
      stackedThreadToast({
        type: "error",
        title: `Couldn’t link ${failed.map(({ ref }) => ref).join(", ")}`,
        description: `“${attempt.title}” is running, but T3 doesn’t know it is about ${failed.length === 1 ? "this pull request" : "these pull requests"}.`,
        timeout: 0,
        actionProps: {
          children: "Try again",
          onClick: () => {
            toastManager.close(id);
            void linkAll(attempt, failed);
          },
        },
      }),
    );
  };
  const start = async () => {
    if (!canStart) return;
    const request =
      draft.unconfirmed ??
      (selection && {
        environmentId,
        pullRequests: chosen.map(({ item }) => ({
          key: item.key,
          url: item.url,
          ref: pullRequestRef(item),
        })),
        title: pullRequestThreadTitle(text, chosen),
        message: pullRequestMessage(text, chosen),
        modelSelection: selection,
      });
    if (request === null) return;
    const result = await startPullRequestThread(request, steps);
    if (result?.outcome !== "sent" || result.attempt === null) return;
    const { attempt } = result;
    const ref = scopeThreadRef(attempt.environmentId, attempt.threadId);
    toastManager.add({
      type: "success",
      title: `Started “${attempt.title}” on ${machine.label}`,
      actionProps: {
        children: "Open thread",
        onClick: () => home.openThread(ref.environmentId, ref.threadId),
      },
    });
    await linkAll(attempt, attempt.pullRequests);
  };

  const write = (next: string) => {
    writePullRequestMessage(next);
    completion.moveTo(next.length);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || completion.onKeyDown(event)) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) void start();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      props.onLeave();
    }
  };

  return (
    <div ref={formRef} className="flex flex-col gap-2.5">
      <Chips
        {...props}
        locked={locked}
        onLeaveOut={(key) => {
          props.onLeaveOut(key);
          completion.focus();
        }}
      />
      <div role="group" aria-label="Quick options" className="flex flex-wrap gap-1.5">
        {QUICK_OPTIONS.map((option) => {
          const { skill } = option;
          if (skill !== null && known !== null && !known.some(({ name }) => name === skill)) {
            return null;
          }
          const pressed = quickOptionOf(text) === option;
          return (
            <Pill
              key={option.label}
              pressed={pressed}
              // Its place is kept while the skills aren't known.
              disabled={locked || (skill !== null && known === null)}
              onClick={() => write(withQuickOption(option, text, chosen.length))}
            >
              {option.label}
            </Pill>
          );
        })}
        <Pill disabled={locked} onClick={() => write(withSkillTrigger(text))}>
          $ Skills
        </Pill>
      </div>
      {text.includes("$")
        ? completion.list(
            known !== null ? null : (
              <span>
                {scanning ? "Loading skills…" : `T3 doesn’t know the skills of ${providerName}`}
              </span>
            ),
          )
        : null}
      <Textarea
        unstyled
        className="-mx-2.5 *:resize-none"
        rows={2}
        value={text}
        readOnly={locked}
        {...completion.fieldProps}
        aria-label="Message"
        data-pull-request-message
        placeholder="Say what to do, or $ for skills"
        onChange={(event) => {
          writePullRequestMessage(event.target.value);
          completion.onEdit(event.target);
        }}
        onKeyDown={onKeyDown}
      />
      {draft.showMessage ? (
        <pre
          tabIndex={0}
          aria-label="Full message"
          dir="auto"
          className="max-h-52 overflow-y-auto rounded-lg border bg-background px-3 py-2.5 font-mono text-xs wrap-anywhere whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {draft.unconfirmed?.message ??
            pullRequestMessage(text.trim() === "" ? "(nothing written yet)" : text, chosen)}
        </pre>
      ) : null}
      <p role="status" className="text-xs text-warning-foreground empty:hidden">
        {status}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {selection ? (
          <ProviderModelPicker
            environmentId={environmentId}
            workspaceCwd={scratchRoot}
            activeInstanceId={selection.instanceId}
            model={selection.model}
            lockedProvider={null}
            instanceEntries={entries}
            modelOptionsByInstance={getCustomModelOptionsByInstance(
              settings,
              providers,
              selection.instanceId,
              selection.model,
            )}
            disabled={locked}
            size="xs"
            // Without its option the picker would name the first model instead.
            {...(offered || !modelName ? {} : { triggerLabel: modelName })}
            onInstanceModelChange={(instanceId, model) =>
              chooseModel(environmentId, pickModelSelection(selection, instanceId, model))
            }
          />
        ) : null}
        {selection && entry ? (
          <TraitsPicker
            provider={entry.driverKind}
            instanceId={selection.instanceId}
            models={entry.models}
            model={selection.model}
            modelOptions={selection.options ?? []}
            allowPromptInjectedEffort={false}
            disabled={locked}
            size="xs"
            onModelOptionsChange={(options) =>
              chooseModel(
                environmentId,
                createModelSelection(selection.instanceId, selection.model, options),
              )
            }
          />
        ) : null}
        <Select
          modal={false}
          disabled={locked}
          value={environmentId}
          onValueChange={(value) => {
            if (value !== null) chooseMachine(value);
          }}
          items={machines.choices.map((choice) => ({
            value: choice.environmentId,
            label: choice.label,
          }))}
        >
          <ComposerSelectControl size="xs" aria-label={`Machine: ${machine.label}`}>
            <EnvironmentMachineIcon kind={machineKind} className="size-3.5 shrink-0" />
            <SelectValue />
          </ComposerSelectControl>
          <SelectPopup alignItemWithTrigger={false}>
            {machines.choices.map((choice) => (
              <SelectItem key={choice.environmentId} value={choice.environmentId}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={draft.showMessage}
          onClick={() => showPullRequestMessage(!draft.showMessage)}
        >
          {draft.showMessage ? "Hide full message" : "See full message"}
        </Button>
        <span className="ms-auto flex items-center gap-1.5">
          <Button size="sm" variant="ghost-muted" disabled={starting} onClick={props.onCancel}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!canStart && !starting}
            // Not disabled while it runs, which would drop the focus.
            aria-disabled={starting}
            onClick={() => void start()}
          >
            {starting ? "Starting…" : draft.status === "unknown" ? "Try again" : "Start thread"}
          </Button>
        </span>
      </div>
    </div>
  );
}

/** A choice to fill the message with, lit while the message is just that. */
function Pill(props: {
  readonly pressed?: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
      className="h-6.5 cursor-pointer rounded-full border px-2.5 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-64 aria-pressed:border-primary aria-pressed:bg-primary/12 aria-pressed:text-foreground"
    >
      {props.children}
    </button>
  );
}
