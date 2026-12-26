// Custom (tkstang/home-pull-requests): what is selected on Home's Pull requests page, the message
// for it, and the start. Outside React, so a start goes on when the page closes, and a second
// Enter finds the first already running.
import type {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { create } from "zustand";

import {
  type HeldPlaces,
  type LaunchedThread,
  type PullRequestGroupId,
  type PullRequestGroupRows,
  placesOf,
  stillLaunched,
} from "./homePullRequests.logic";

export interface StartRequest {
  readonly environmentId: EnvironmentId;
  readonly pullRequests: ReadonlyArray<{
    readonly key: string;
    readonly url: string;
    readonly ref: string;
  }>;
  readonly title: string;
  readonly message: string;
  readonly modelSelection: ModelSelection;
}

/** One launch. Sending it again with the same ids can't start a second thread. */
export interface StartAttempt extends StartRequest {
  readonly projectId: ProjectId;
  readonly runtimeMode: RuntimeMode;
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly commandId: CommandId;
  readonly createdAt: string;
}

export interface StartSteps {
  /** Null when the machine has no place for a thread without a project. */
  readonly prepare: (
    request: StartRequest,
  ) => Promise<Omit<StartAttempt, keyof StartRequest> | null>;
  /** Still open on the latest visible shells, even when Home is no longer mounted. */
  readonly listed: () => ReadonlySet<string>;
  /** The pull requests a thread has begun on since they were selected, by name. */
  readonly taken: (request: StartRequest) => ReadonlyArray<string>;
  /** "failed" only when it is certain that this try started nothing. */
  readonly launch: (attempt: StartAttempt) => Promise<"sent" | "failed" | "unknown">;
  readonly link: (thread: ScopedThreadRef, url: string) => Promise<void>;
}

interface HomePullRequestsState {
  readonly selected: ReadonlyArray<string>;
  /** Selected ones that left the list. Their message stays to read, and they never come back by themselves. */
  readonly gone: ReadonlyArray<string>;
  /** Where a Shift-click's range starts. */
  readonly last: string | null;
  readonly held: HeldPlaces | null;
  readonly open: Readonly<Record<PullRequestGroupId, boolean>>;
  /** Null until something is written: the box then holds what fits the selection. */
  readonly text: string | null;
  readonly pickedSkills: ReadonlyArray<string>;
  readonly showMessage: boolean;
  readonly status: "idle" | "starting" | "failed" | "taken" | "unknown";
  readonly taken: ReadonlyArray<string>;
  /** The start T3 didn't confirm. It is sent again as it was. */
  readonly unconfirmed: StartAttempt | null;
  /** The machine and models the box opened with. Only a choice in the box changes them. */
  readonly machine: EnvironmentId | null;
  readonly models: Readonly<Record<string, ModelSelection>>;
  readonly launched: Readonly<Record<string, LaunchedThread>>;
  /** What was just started, in the order it was listed, until the page has put the focus there. */
  readonly started: {
    readonly keys: ReadonlyArray<string>;
    readonly order: ReadonlyArray<string>;
  } | null;
}

const NO_DRAFT = {
  selected: [],
  gone: [],
  last: null,
  held: null,
  text: null,
  pickedSkills: [],
  showMessage: false,
  status: "idle",
  taken: [],
  unconfirmed: null,
  machine: null,
  models: {},
} as const;

export const useHomePullRequestsStore = create<HomePullRequestsState>(() => ({
  ...NO_DRAFT,
  open: { needs: true, merge: true, progress: false, unknown: false },
  launched: {},
  started: null,
}));

const { getState: get, setState: set } = useHomePullRequestsStore;

/** While a start runs or is unconfirmed, what it was for can't change. */
const locked = () => get().status === "starting" || get().status === "unknown";

export function selectPullRequests(
  next: (selected: ReadonlyArray<string>) => ReadonlyArray<string>,
  groups: ReadonlyArray<PullRequestGroupRows>,
  last: string | null,
): void {
  if (locked()) return;
  const state = get();
  const selected = next(state.selected);
  if (selected.length === 0) {
    if (state.selected.length > 0) set({ ...NO_DRAFT, last });
    return;
  }
  const held = state.held ?? placesOf(groups);
  if (state.selected.length > 0) return set({ selected, last, held });
  // A new selection never takes over the message of one that left the list.
  const { machine, models } = state;
  set({ ...NO_DRAFT, machine, models, selected, last, held: placesOf(groups) });
}

/** Takes a pull request that left the list out of the box. */
export function dismissGonePullRequest(key: string): void {
  if (locked()) return;
  const gone = get().gone.filter((other) => other !== key);
  set(gone.length === 0 && get().selected.length === 0 ? NO_DRAFT : { gone });
}

/** Follows the thread list: which selected pull requests left it, and which starts it now shows. */
export function observePullRequests(
  listed: ReadonlyArray<string>,
  allThreads: ReadonlyArray<EnvironmentThreadShell>,
): void {
  const state = get();
  const launched = stillLaunched(state.launched, allThreads);
  if (launched !== state.launched) set({ launched });
  const left = state.selected.filter((key) => !listed.includes(key));
  if (left.length === 0) return;
  const selected = state.selected.filter((key) => listed.includes(key));
  // With nothing written there is nothing to keep.
  if (selected.length === 0 && state.text === null && !locked()) return set(NO_DRAFT);
  set({ selected, gone: [...state.gone, ...left] });
}

/** Clears the selection and its message. A start that is still running keeps both. */
export function clearPullRequestSelection(): void {
  if (get().status !== "starting") set(NO_DRAFT);
}

/** Holds the rows still where they are now while some are selected, as when the page opens. */
export const holdPlaces = (groups: ReadonlyArray<PullRequestGroupRows>): void =>
  set((state) => ({ held: state.selected.length > 0 ? placesOf(groups) : null }));

/** Lets rows move again, once the page that held them is gone. */
export const releaseHeldPlaces = (): void => set({ held: null });

export const pinMachine = (machine: EnvironmentId): void => set({ machine });

export const pinModel = (environmentId: EnvironmentId, selection: ModelSelection): void =>
  set((state) => ({ models: { ...state.models, [environmentId]: selection } }));

export const forgetStarted = (): void => set({ started: null });

export const togglePullRequestGroup = (id: PullRequestGroupId): void =>
  set((state) => ({ open: { ...state.open, [id]: !state.open[id] } }));

export function writePullRequestMessage(text: string, pickedSkill?: string): void {
  if (locked()) return;
  set((state) => ({
    text,
    status: "idle",
    pickedSkills:
      pickedSkill === undefined ? state.pickedSkills : [...state.pickedSkills, pickedSkill],
  }));
}

export const showPullRequestMessage = (showMessage: boolean): void => set({ showMessage });

/**
 * Starts one thread for `request`, or repeats the start T3 didn't confirm. Null when a start is
 * already running.
 */
export async function startPullRequestThread(
  request: StartRequest,
  steps: StartSteps,
): Promise<{
  readonly outcome: "sent" | "failed" | "taken" | "unknown";
  readonly attempt: StartAttempt | null;
} | null> {
  const { status, unconfirmed } = get();
  if (status === "starting") return null;
  set({ status: "starting" });
  const repeated = status === "unknown" ? unconfirmed : null;
  let attempt = repeated;
  if (attempt === null) {
    const prepared = await steps.prepare(request);
    if (prepared === null) {
      set({ status: "failed" });
      return { outcome: "failed", attempt: null };
    }
    // The message already names every target. Never send a stale list or silently shorten it.
    const { selected } = get();
    const listed = steps.listed();
    if (request.pullRequests.some(({ key }) => !selected.includes(key) || !listed.has(key))) {
      set({ status: "failed" });
      return { outcome: "failed", attempt: null };
    }
    const taken = steps.taken(request);
    if (taken.length > 0) {
      set({ status: "taken", taken });
      return { outcome: "taken", attempt: null };
    }
    attempt = { ...request, ...prepared };
  }
  const answer = await steps.launch(attempt);
  // A refusal of the repeat says nothing about the first try.
  const outcome = answer === "failed" && repeated !== null ? "unknown" : answer;
  if (outcome !== "sent") {
    set({ status: outcome, unconfirmed: outcome === "unknown" ? attempt : null });
    return { outcome, attempt };
  }
  const { environmentId, threadId, title, pullRequests } = attempt;
  const thread = { environmentId, threadId, title, seen: false };
  const keys = pullRequests.map(({ key }) => key);
  set((state) => ({
    ...NO_DRAFT,
    started: { keys, order: state.held?.map(({ key }) => key) ?? keys },
    open: { ...state.open, progress: true },
    launched: {
      ...state.launched,
      ...Object.fromEntries(keys.map((key) => [key, thread])),
    },
  }));
  return { outcome, attempt };
}

/** Links the attempt's pull requests to its thread and returns the ones that failed. */
export async function linkStartedThread(
  attempt: StartAttempt,
  link: StartSteps["link"],
  pullRequests: StartAttempt["pullRequests"],
): Promise<StartAttempt["pullRequests"]> {
  const { environmentId, threadId } = attempt;
  const results = await Promise.allSettled(
    pullRequests.map(({ url }) => link({ environmentId, threadId }, url)),
  );
  return pullRequests.filter((_, index) => results[index]?.status === "rejected");
}
