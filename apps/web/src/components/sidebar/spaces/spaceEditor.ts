/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import {
  describeDifference,
  nextStep,
  readVersion,
  settleSend,
  SPACE_DOCUMENTS,
  type DocumentStep,
  type SharedContents,
  type EditingRecord,
  type ProjectGrouping,
  type SpaceContents,
  type SpaceDocument,
  type SpaceSend,
} from "@tscode/shared/mobile-spaces/spaceEditing";
import type { SpaceSnapshot } from "@tscode/shared/mobile-spaces/snapshot";
import * as Equal from "effect/Equal";
import { useEffect } from "react";
import { create } from "zustand";

import { isElectron } from "~/env";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  persistClientSettingsUpdate,
  subscribeClientSettings,
} from "~/hooks/useSettings";
import { randomUUID } from "~/lib/utils";
import { toastManager } from "../../ui/toast";
import {
  adoptGroupLinks,
  hasGroupLinks,
  storedGroupLinks,
  useGroupNestingStore,
} from "../nesting/groupNestingStore";
import {
  adoptSuperpins,
  hasSuperpins,
  storedSuperpins,
  useSuperpins,
} from "../superpin/superpinStore";
import { startNestSync } from "../nesting/threadNestSync";
import { sanitizeSidebarSpacesState } from "./sidebarSpaces.logic";
import {
  adoptFollowedSpaces,
  ownBeside,
  readSpaceSources,
  useSidebarSpacesStore,
} from "./sidebarSpacesStore";
import { decodeSpaceDots, joinStoredSpaces, splitStoredSpaces } from "./spaceDots.logic";
import {
  EDIT_SPACES_STORAGE_KEY,
  FOLLOW_SPACES_STORAGE_KEY,
  readEditing,
  readEditingRecord,
  readFollowing,
  useSpaceFollow,
} from "./spaceFollow";
import { isSaved, refreshFollowedSpaces, restartFollowing } from "./spaceFollower";
import { fetchSharedSpaces, type SharedSpaces } from "./spaceFollower.logic";
import {
  MAX_DOCUMENT_BYTES,
  parseService,
  putDocument,
  storedSpaceSnapshot,
  type SpaceService,
} from "./spacePublisher.logic";
import { readPublisherProfile, savePublisherProfile, SPACES_LOCK } from "./spacePublisherProfile";

const REFRESH_MS = 60_000;
/** More edits than this in one go wait for the next round. */
const MAX_STEPS = 20;

export const spaceEditingMessages = {
  off: "Off. This Mac doesn’t change the shared Spaces.",
  checking: "Checking the shared Spaces…",
  shared: "Shared. Changes go to your other devices by themselves.",
  choose: "Waiting for you to choose. Until then nothing is sent from this Mac.",
  grouping: "Shared, except for project grouping. That waits for you to choose.",
  empty: "Make a Space first. There is none on this Mac or on the service.",
  unavailable: "Can’t reach the service. Changes from this Mac go out once it’s back.",
  rejected:
    "The service refused. Check its address and the write token. Until then nothing is sent.",
  readOnly: "That is the read token. Editing needs the write token.",
  unversioned:
    "The service doesn’t require versions, so another device could overwrite a change. Update it and switch that on first. Until then nothing is sent.",
  damaged:
    "The shared copy is missing, or this version can’t read it. Nothing is sent or replaced until it’s back.",
  unsaved:
    "What you see here isn’t completely saved on this Mac, so nothing is sent. A reload goes back to the last saved copy. Changing the same thing once more saves all of it again.",
  oversized:
    "Your Spaces are over the service’s 1 MB limit. Nothing is sent until they are smaller.",
  storage:
    "This Mac can’t save what it needs for sharing. Nothing is sent, and it tries again. If this stays, turn editing off and on.",
  unfinished:
    "The copy you should see now isn’t completely saved on this Mac yet. Until it is, nothing is sent and your Spaces can’t be changed here. It tries again by itself.",
  invalid:
    "Enter an HTTPS URL ending in /spaces without credentials, query or fragment, and a valid write token. HTTP is allowed on loopback only.",
} as const;
export type SpaceEditingStatus = keyof typeof spaceEditingMessages;

/** Sharing stops until the user does something, so these show outside Settings too. */
const NEEDS_USER: ReadonlySet<SpaceEditingStatus> = new Set([
  "rejected",
  "readOnly",
  "unversioned",
  "damaged",
  "unsaved",
  "oversized",
  "storage",
  "unfinished",
]);

type Contents = Partial<SpaceContents>;

/** What the user was shown. A choice counts for exactly this. */
type Question =
  | { readonly about: "copies"; readonly mine: Contents; readonly theirs: Contents }
  | {
      readonly about: "grouping";
      readonly mine: ProjectGrouping;
      readonly theirs: ProjectGrouping;
    };

/** The copy that wasn't kept, and the one it would replace. */
interface PutAside {
  readonly mine: Contents;
  readonly theirs: Contents;
}

type Choice =
  | { readonly side: "mine" | "theirs"; readonly question: Question }
  | { readonly side: "restore"; readonly aside: PutAside };

export const useSpaceEditing = create<{
  readonly on: boolean;
  readonly status: SpaceEditingStatus;
  readonly question: Question | null;
  /** Whether a copy in it was known to be the last shared one, so another device did change it. */
  readonly changedThere: boolean;
  readonly aside: PutAside | null;
  /** Why editing can't be turned off yet. */
  readonly left: string | null;
}>(() => ({
  on: readEditing(),
  status: "off",
  question: null,
  changedThere: false,
  aside: null,
  left: null,
}));

const QUESTION_NOTICE = "space-question";
const PROBLEM_NOTICE = "space-editing";

function only<T extends object>(contents: T, names: readonly SpaceDocument[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(contents).filter(([name]) => names.some((other) => other === name)),
  ) as Partial<T>;
}

const documentsIn = (contents: object) => SPACE_DOCUMENTS.filter((name) => name in contents);

/** Null too when it is what the shared copy has by now. */
function putAside(): PutAside | null {
  const record = readEditingRecord();
  if (!record?.putAside) return null;
  const mine = record.putAside;
  const theirs = only(record.shared, documentsIn(mine)) as Contents;
  // The project grouping isn't put back, so it is no difference.
  const { spaces } = theirs;
  const same = mine.spaces && spaces ? { ...spaces, ...groupingIn(mine.spaces) } : spaces;
  return Equal.equals(mine, { ...theirs, ...(same ? { spaces: same } : {}) })
    ? null
    : { mine, theirs };
}

function status(next: SpaceEditingStatus) {
  const { status: last, on } = useSpaceEditing.getState();
  useSpaceEditing.setState({
    status: next,
    aside: putAside(),
    ...(next === "shared" ? { left: null } : {}),
  });
  if (next === "shared") settled();
  if (!NEEDS_USER.has(next)) toastManager.close(PROBLEM_NOTICE);
  else if (on && next !== last) {
    toastManager.add({
      id: PROBLEM_NOTICE,
      type: "warning",
      title: "This Mac has stopped sharing your Spaces",
      description: `${spaceEditingMessages[next]} See Settings › Spaces.`,
      timeout: 0,
      data: { fullDescription: true },
    });
  }
}

function settled() {
  useSpaceEditing.setState({ question: null });
  toastManager.close(QUESTION_NOTICE);
}

export function describeQuestion(question: Question) {
  return question.about === "copies"
    ? {
        title: useSpaceEditing.getState().changedThere
          ? "Your Spaces also changed on another device"
          : "This Mac’s Spaces differ from the shared ones",
        text: `${describeDifference(question.mine, question.theirs)} Your choice counts for the whole copy.`,
        theirs: "Keep the shared one",
        mine: "Use mine",
      }
    : {
        title: "Project grouping is different on this Mac",
        text: "Your other Macs keep the shared one until you choose.",
        theirs: "Put the shared one back",
        mine: "Use it on every Mac",
      };
}

function ask(question: Question, title?: string, why = "") {
  const asked = describeQuestion(question);
  toastManager.add({
    id: QUESTION_NOTICE,
    type: "warning",
    title: title ?? asked.title,
    description: `${asked.text}${why}`,
    timeout: 0,
    actionProps: { children: asked.mine, onClick: () => void answerSpaces("mine", question) },
    data: {
      fullDescription: true,
      actionLayout: "stacked-end",
      actionVariant: "outline",
      secondaryActionProps: {
        children: asked.theirs,
        onClick: () => void answerSpaces("theirs", question),
      },
    },
  });
}

/**
 * The Spaces as a restart reads them back, without what depends on this Mac's temporary ones. Copies
 * are only ever compared, stored and sent like this, so a restart never looks like an edit.
 */
export function asReadBack(snapshot: SpaceSnapshot): SpaceSnapshot {
  const { permanent, dots } = splitStoredSpaces(snapshot.spaces);
  return {
    ...snapshot,
    spaces: joinStoredSpaces(
      sanitizeSidebarSpacesState({ spaces: permanent }).spaces,
      decodeSpaceDots(dots),
    ),
  };
}

export const groupingOf = (settings: ProjectGroupingSettings): ProjectGrouping => ({
  projectGrouping: settings.sidebarProjectGroupingMode,
  projectGroupingOverrides: settings.sidebarProjectGroupingOverrides,
});

export const groupingIn = (spaces: ProjectGrouping): ProjectGrouping => ({
  projectGrouping: spaces.projectGrouping,
  projectGroupingOverrides: spaces.projectGroupingOverrides,
});

const hasGrouping = (settings: ProjectGroupingSettings, spaces: ProjectGrouping) =>
  Equal.equals(groupingOf(settings), groupingIn(spaces));

const withGrouping = <T extends ProjectGroupingSettings>(settings: T, to: ProjectGrouping): T => ({
  ...settings,
  sidebarProjectGroupingMode: to.projectGrouping,
  sidebarProjectGroupingOverrides: to.projectGroupingOverrides,
});

/**
 * This Mac's own copies. "unused" was never touched. Null when they can't be trusted: storage is
 * damaged, or an edit wasn't saved. Spaces come with `grouping` instead of this Mac's own one, which
 * is always asked about by itself.
 */
function readOwn(shared: SharedContents, grouping: ProjectGrouping) {
  const spaces = storedSpaceSnapshot(
    useSidebarSpacesStore.getState(),
    readSpaceSources(),
    withGrouping(getClientSettings(), grouping),
  );
  const outer = storedGroupLinks();
  const threadKeys = storedSuperpins();
  // A copy that was shared from here can't be unused: its storage is gone.
  const was = (name: "groups" | "superpins") => shared[name] && shared[name] !== "unknown";
  if (!spaces || (!outer && (hasGroupLinks() || was("groups")))) return null;
  if (!threadKeys && (hasSuperpins() || was("superpins"))) return null;
  return {
    spaces: asReadBack(spaces),
    groups: outer ? ({ version: 1, outer } as const) : "unused",
    superpins: threadKeys ? ({ version: 1, threadKeys } as const) : "unused",
  } as const;
}
type Own = NonNullable<ReturnType<typeof readOwn>>;

/** What comes with the shared Spaces, so that comparing them leaves the grouping out. */
const sharedGrouping = ({ spaces }: SharedContents) =>
  spaces && spaces !== "unknown" ? groupingIn(spaces) : groupingOf(getClientSettings());

const hasUnsent = (own: Own, { shared, grouping }: EditingRecord) =>
  !grouping ||
  !hasGrouping(getClientSettings(), grouping) ||
  SPACE_DOCUMENTS.some((name) => own[name] !== "unused" && !Equal.equals(own[name], shared[name]));

function savedRecord(): EditingRecord {
  const record = readEditingRecord();
  if (!record) throw new Error("The record of shared Spaces is damaged");
  const { spaces } = record.shared;
  // An update of this app can read the same copy back differently.
  return spaces && spaces !== "unknown"
    ? { ...record, shared: { ...record.shared, spaces: asReadBack(spaces) } }
    : record;
}

function saveRecord(record: EditingRecord) {
  window.localStorage.setItem(EDIT_SPACES_STORAGE_KEY, JSON.stringify(record));
}

/** Whether storage holds these, apart from the project grouping. */
function holds({ spaces, groups, superpins }: Contents) {
  return isSaved(
    {
      ...(spaces ? { snapshot: spaces } : {}),
      links: groups ?? null,
      superpins: superpins ?? null,
    },
    spaces ? withGrouping(getClientSettings(), spaces) : undefined,
  );
}

const contentsOf = ({ spaces, groups, superpins }: SharedSpaces): Contents => ({
  ...(spaces.copy ? { spaces: spaces.copy.content } : {}),
  ...(groups.copy ? { groups: groups.copy.content } : {}),
  ...(superpins.copy ? { superpins: superpins.copy.content } : {}),
});

/**
 * One round for all three documents. After every wait it looks at this Mac's own copies again, and
 * from there to the next save nothing waits. Nothing happens that isn't saved in the record first.
 */
async function round(options: {
  readonly signal: AbortSignal;
  readonly choice: Choice | null;
  /** Bring back a notice that was closed. */
  readonly remind: boolean;
}): Promise<SpaceEditingStatus> {
  const { signal } = options;
  let { choice } = options;
  await ensureClientSettingsHydrated();
  let record = savedRecord();
  let read: SharedSpaces | null = null;

  const save = (change: Partial<EditingRecord>) => {
    const next = { ...record, ...change };
    saveRecord(next);
    record = next;
  };

  /** Saves all of it in the record first. `finishTakeover` does the rest. */
  const takeOver = (documents: Contents, change: Partial<EditingRecord> = {}, restore = false) => {
    const own = documents.spaces ? ownBeside(documents.spaces) : { temporary: [], selection: null };
    save({ ...change, takeover: { documents, restore, own } });
    useSpaceFollow.setState({ takingOver: true });
  };

  /** Now or after a restart. Edits stay refused until storage holds all of it: false until then. */
  const finishTakeover = () => {
    if (!record.takeover) return true;
    const { documents, restore, own } = record.takeover;
    const { spaces, groups, superpins } = documents;
    if (spaces) adoptFollowedSpaces(spaces, own);
    if (groups) adoptGroupLinks(groups.outer);
    if (superpins) adoptSuperpins(superpins.threadKeys);
    if (!holds(documents)) return false;
    save({
      takeover: null,
      ...(restore ? { putAside: null } : { shared: { ...record.shared, ...documents } }),
    });
    useSpaceFollow.setState({ takingOver: false });
    return true;
  };

  if (!finishTakeover()) return "unfinished";
  // Also without the service, an edit that isn't saved has to show.
  if (!readOwn(record.shared, sharedGrouping(record.shared))) return "unsaved";
  const saved = await readPublisherProfile().catch(() => null);
  if (!saved) return "rejected";
  const profile = { ...saved, endpoint: record.endpoint };

  /** Null when the round can go on. */
  const send = async (sent: SpaceSend, current: SharedSpaces) => {
    // Chromium keeps a write in memory for up to a minute. A crash must not forget this one.
    await window.desktopBridge?.flushLocalStorage?.().catch(() => undefined);
    const response = await putDocument(
      profile,
      sent.document,
      JSON.stringify(sent.content),
      signal,
      {
        ...(sent.version === null ? { "If-None-Match": "*" } : { "If-Match": `"${sent.version}"` }),
        "Spaces-Send": `${record.device}.${sent.id}`,
      },
    );
    const version = response?.status === 204 ? readVersion(response.headers) : null;
    if (version !== null) {
      const { document, content } = sent;
      save({ shared: { ...record.shared, [document]: content }, sent: null });
      const copy = { version, content };
      read = { ...current, [document]: { ...current[document], copy } } as SharedSpaces;
      return null;
    }
    read = null;
    switch (response?.status) {
      // An earlier try may have been taken, also one the browser repeated by itself. The next read
      // tells.
      case 412:
        return null;
      // These refuse the document itself, so no request with it was ever taken.
      case 400:
      case 413:
        save({ sent: null });
        return response.status === 413 ? "oversized" : "rejected";
      case 428:
        return "unversioned";
    }
    // Anything else can hide that the service took it. The next round finds out.
    return response && response.status >= 400 && response.status < 500 ? "rejected" : "unavailable";
  };

  for (let step = 0; step < MAX_STEPS && !signal.aborted; step++) {
    if (!read) {
      const answer = await fetchSharedSpaces(profile, signal);
      if (typeof answer === "string") return answer;
      const { copy, accepted } = answer.spaces;
      read = {
        ...answer,
        spaces: { copy: copy && { ...copy, content: asReadBack(copy.content) }, accepted },
      };
    }
    const current: SharedSpaces = read;
    const now = contentsOf(current);
    if (SPACE_DOCUMENTS.some((name) => record.shared[name] && !now[name])) return "damaged";

    const { sent } = record;
    if (sent) {
      const { copy, accepted } = current[sent.document];
      const version = copy?.version ?? null;
      const outcome = settleSend(sent, record.device, { version, accepted });
      if (outcome === "again") {
        const failed = await send(sent, current);
        if (failed) return failed;
      } else {
        const content = outcome === "arrived" ? sent.content : "unknown";
        save({ sent: null, shared: { ...record.shared, [sent.document]: content } });
      }
      continue;
    }

    const own = readOwn(record.shared, now.spaces ?? sharedGrouping(record.shared));
    if (!own) return "unsaved";
    const steps = SPACE_DOCUMENTS.map((name) => {
      const shared = record.shared[name];
      return [
        name,
        nextStep({
          own: own[name],
          // Compared without the grouping, which has a question of its own.
          shared:
            now.spaces && shared && shared !== "unknown" && "spaces" in shared
              ? { ...shared, ...groupingIn(now.spaces) }
              : shared,
          now: now[name],
        }),
      ] as const;
    });
    const having = (step: DocumentStep) => steps.flatMap(([n, s]) => (s === step ? [n] : []));

    // What both have is agreed on before anything is asked, and what is asked about isn't until then.
    // Otherwise an older copy would still count as the last shared one, and undoing one of these edits
    // would look like no edit at all.
    const clashing = having("clash");
    const agreed: SharedContents = { ...record.shared, ...only(now, having("nothing")) };
    const seen = Object.fromEntries(
      documentsIn(now).map((name) => [
        name,
        clashing.includes(name) ? "unknown" : (agreed[name] ?? "unknown"),
      ]),
    ) as SharedContents;
    const changedThere = clashing.some((name) => (record.shared[name] ?? "unknown") !== "unknown");
    // Nor is a project grouping, unless both have it or only the other Mac changed it.
    const settings = getClientSettings();
    const { grouping: before } = record;
    const grouping =
      now.spaces && hasGrouping(settings, now.spaces)
        ? groupingIn(now.spaces)
        : before && hasGrouping(settings, before)
          ? before
          : null;
    if (!Equal.equals([seen, grouping], [record.shared, before])) save({ shared: seen, grouping });

    if (choice?.side === "restore") {
      const { putAside } = record;
      const { aside } = choice;
      choice = null;
      if (
        putAside &&
        having("nothing").length === SPACE_DOCUMENTS.length &&
        Equal.equals(putAside, aside.mine) &&
        Equal.equals(only(record.shared, documentsIn(putAside)), aside.theirs)
      ) {
        takeOver(putAside, {}, true);
        if (!finishTakeover()) return "unfinished";
        continue;
      }
      toastManager.add({
        type: "info",
        title: "Nothing was put back",
        description: "Your Spaces changed meanwhile. Look at them, then choose again.",
      });
    }
    /** Null, with the question open, unless he chose about exactly this. Until then a choice is kept. */
    const answered = (question: Question) => {
      const chosen = choice;
      choice = null;
      if (chosen && chosen.side !== "restore" && Equal.equals(chosen.question, question)) {
        return chosen.side;
      }
      const { question: last } = useSpaceEditing.getState();
      // Asked about, a copy isn't known any more. So the first time decides.
      useSpaceEditing.setState({ question, ...(last?.about === "copies" ? {} : { changedThere }) });
      if (options.remind || !Equal.equals(last, question)) {
        ask(question, chosen ? "This changed meanwhile, so choose again" : undefined);
      }
      return null;
    };

    if (clashing.length > 0) {
      const mine = only(own, clashing) as Contents;
      const question: Question = { about: "copies", mine, theirs: only(now, clashing) };
      const side = answered(question);
      if (!side) return "choose";
      // From here on, a copy that is kept is a plain edit made on theirs.
      if (side === "mine")
        save({ shared: { ...record.shared, ...question.theirs }, putAside: null });
      else takeOver(question.theirs, { putAside: mine });
      // Written down, so it is settled, also when storing the copy fails now.
      settled();
      if (!finishTakeover()) return "unfinished";
      continue;
    }

    if (now.spaces && grouping && !Equal.equals(grouping, groupingIn(now.spaces))) {
      const { spaces } = now;
      // Not known until it is done. Cut short, one that isn't the shared one is asked about.
      save({ grouping: null });
      await persistClientSettingsUpdate((latest) =>
        hasGrouping(latest, grouping) ? withGrouping(latest, spaces) : latest,
      ).catch(() => undefined);
      continue;
    }

    const taken = having("take");
    if (taken.length > 0) {
      takeOver(only(now, taken));
      if (!finishTakeover()) return "unfinished";
      continue;
    }
    const [document] = having("send");
    let content = document && (own[document] as SpaceContents[typeof document]);
    if (!content) {
      if (!now.spaces || hasGrouping(settings, now.spaces)) return "shared";
      const mine = groupingOf(settings);
      const question: Question = { about: "grouping", mine, theirs: groupingIn(now.spaces) };
      const side = answered(question);
      if (!side) return "grouping";
      const { theirs } = question;
      // T3 shows a grouping before it is saved and hides a failure. This one tells.
      const kept = await persistClientSettingsUpdate((latest) =>
        side === "theirs" && hasGrouping(latest, mine) ? withGrouping(latest, theirs) : latest,
      ).catch(() => null);
      if (!kept) return "unsaved";
      settled();
      if (side === "theirs" || !hasGrouping(kept, mine)) continue;
      content = { ...now.spaces, ...mine };
    }
    if (new TextEncoder().encode(JSON.stringify(content)).byteLength > MAX_DOCUMENT_BYTES) {
      return "oversized";
    }
    const name = document ?? "spaces";
    const version = current[name].copy?.version ?? null;
    const next: SpaceSend = { document: name, version, content, id: randomUUID() };
    save({ sent: next });
    const failed = await send(next, current);
    if (failed) return failed;
  }
  return "checking";
}

let sync: ((options?: { choice?: Choice; quiet?: boolean }) => Promise<void>) | undefined;
let stop: (() => void) | undefined;

/** Now, instead of at the next occasion. */
export async function syncSpaces() {
  await sync?.();
}

export async function answerSpaces(side: "mine" | "theirs", question: Question) {
  await sync?.({ choice: { side, question } });
  const { question: still, status: now } = useSpaceEditing.getState();
  // The round didn't get to it, so the same notice says why.
  if (still && now !== "choose" && now !== "grouping") {
    const why = now === "unavailable" ? "Can’t reach the service." : spaceEditingMessages[now];
    ask(still, "Not settled yet", ` Nothing was replaced. ${why}`);
  }
}

/** Brings back the copy that wasn't kept in the last clash, as a new edit. */
export async function putSpacesBack(aside: PutAside) {
  await sync?.({ choice: { side: "restore", aside } });
}

/** What keeps editing on, or null. */
export function leftToDo(): string | null {
  // Nothing in a damaged record can be trusted. Starting over compares both copies again.
  if (!readEditingRecord()) return null;
  const record = savedRecord();
  const { takeover, sent, shared } = record;
  if (takeover) return "A copy from another device isn’t saved completely yet.";
  if (sent) return "The last change was sent, but the service hasn’t answered yet.";
  const own = readOwn(shared, sharedGrouping(shared));
  if (!own) return spaceEditingMessages.unsaved;
  if (!hasUnsent(own, record)) return null;
  return useSpaceEditing.getState().question
    ? "Something waits for you to choose first."
    : "Changes from this Mac haven’t been sent yet.";
}

/** Saves a record for a new start. The first round compares this Mac's copies with the service's. */
function start(
  on: boolean,
  endpoint: string,
  change: Pick<Partial<EditingRecord>, "shared" | "grouping" | "takeover"> = {},
) {
  const last = readEditingRecord();
  saveRecord({
    device: last?.device ?? randomUUID(),
    on,
    endpoint,
    shared: {},
    grouping: null,
    sent: null,
    takeover: null,
    putAside: last?.putAside ?? null,
    ...change,
  });
}

/**
 * Off, also when a switch was cut short before, unless this Mac goes on to follow. The last copy and
 * the token stay.
 */
export function endEditing(follows = false) {
  if (!follows) window.localStorage.removeItem(FOLLOW_SPACES_STORAGE_KEY);
  start(false, "");
}

/** Refuses edits while it runs. One made between its checks and the switch would belong to neither. */
export async function closed<T>(change: () => Promise<T>): Promise<T> {
  useSpaceFollow.setState({ takingOver: true });
  try {
    return await change();
  } finally {
    useSpaceFollow.setState({ takingOver: !!readEditingRecord()?.takeover });
  }
}

/**
 * Starts editing the Spaces shared through this service, or through the saved one. Until that worked,
 * a Mac that follows goes on following, with the token it had. Returns why it didn't, or null.
 */
export async function startSpaceEditing(entered?: SpaceService) {
  status("checking");
  // What it follows is then the same as what is shared, so there is nothing to ask.
  if (readFollowing() !== null) await refreshFollowedSpaces();
  const change = async (): Promise<SpaceEditingStatus | null> => {
    if (readEditing()) return null;
    const service = entered
      ? parseService(entered)
      : await readPublisherProfile().catch(() => null);
    if (!service) return "invalid";
    const { endpoint, token } = service;
    await ensureClientSettingsHydrated();
    const grouping = groupingOf(getClientSettings());
    const read = await fetchSharedSpaces(service, new AbortController().signal);
    if (typeof read === "string") return read;
    const documents = contentsOf(read);
    const { spaces } = documents;
    const { removedLast, spaces: own } = useSidebarSpacesStore.getState();
    const some = own.some((space) => !space.temporary);
    if (!some && !spaces?.spaces.length) return "empty";
    // After he deleted the last one, having none is a copy of its own.
    const has = some || removedLast;
    if (has && !readOwn({}, groupingOf(getClientSettings()))) return "unsaved";
    if (entered) await savePublisherProfile(endpoint, token);
    if (has || !spaces) {
      const seen = documentsIn(documents).map((name) => [name, "unknown"]);
      start(true, endpoint, { shared: Object.fromEntries(seen) as SharedContents });
    } else {
      // Settings said so before. Counting this Mac's own grouping as shared has it replaced too,
      // unless he changed it since.
      start(true, endpoint, {
        shared: { spaces },
        grouping,
        takeover: { documents, restore: false, own: ownBeside(spaces) },
      });
    }
    // That ended following. What is left of it goes away when editing ends, if not here.
    window.localStorage.removeItem(FOLLOW_SPACES_STORAGE_KEY);
    restartFollowing();
    return null;
  };
  const failed = await navigator.locks
    .request(SPACES_LOCK, () => closed(change))
    .catch(() => "storage" as const);
  restartSpaceEditing();
  if (failed) status(failed);
  return failed;
}

/** What waits to go out stays. Returns why the token from before is still used, or null. */
export async function replaceSpaceToken(token: string): Promise<SpaceEditingStatus | null> {
  const change = async () => {
    const { endpoint } = savedRecord();
    if (!parseService({ endpoint, token })) return "invalid";
    const read = await fetchSharedSpaces({ endpoint, token }, new AbortController().signal);
    if (typeof read === "string") return read;
    await savePublisherProfile(endpoint, token);
    return null;
  };
  const failed = await navigator.locks.request(SPACES_LOCK, change).catch(() => "storage" as const);
  if (!failed) restartSpaceEditing();
  return failed;
}

/** Turns editing off and keeps the last copy, or says what is left to do first. */
export async function stopSpaceEditing() {
  const left = await navigator.locks
    .request(SPACES_LOCK, async () => {
      await ensureClientSettingsHydrated();
      const left = leftToDo();
      // Nothing waits between looking and this.
      if (left === null) endEditing();
      return left;
    })
    .catch(() => spaceEditingMessages.storage);
  if (left === null) restartSpaceEditing();
  else useSpaceEditing.setState({ left });
}

export function restartSpaceEditing() {
  stop?.();
  const on = readEditing();
  useSpaceEditing.setState({ on, status: on ? "checking" : "off", left: null });
  settled();
  if (!on) {
    toastManager.close(PROBLEM_NOTICE);
    return;
  }

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const syncNests = startNestSync(signal, null);
  let last: Promise<void> = Promise.resolve();
  let waiting: Promise<void> | null = null;
  // One round runs and one can wait behind it. A choice always gets a round of its own.
  sync = (options = {}) => {
    syncNests();
    const { choice = null, quiet = false } = options;
    if (waiting && !choice) return waiting;
    const next = last.then(async () => {
      if (waiting === next) waiting = null;
      const result = await navigator.locks
        .request(SPACES_LOCK, { signal }, () => round({ signal, choice, remind: !quiet }))
        .catch(() => (readEditingRecord()?.takeover ? "unfinished" : "storage"));
      if (!signal.aborted) status(result);
    });
    last = next;
    if (!choice) waiting = next;
    return next;
  };

  let timer: ReturnType<typeof setTimeout>;
  function changed() {
    clearTimeout(timer);
    // Its own stores of a takeover aren't edits, and nothing else gets through until it is done.
    if (useSpaceFollow.getState().takingOver) return;
    timer = setTimeout(() => {
      // Most changes to these stores only switch the view. What a question is about always counts as unsent.
      if (readEditingRecord()) {
        const record = savedRecord();
        const own = readOwn(record.shared, sharedGrouping(record.shared));
        if (own && !hasUnsent(own, record)) return;
      }
      void sync?.({ quiet: true });
    }, 500);
  }
  const unsubscribe = [
    useSidebarSpacesStore.subscribe(changed),
    useGroupNestingStore.subscribe(changed),
    useSuperpins.subscribe(changed),
    subscribeClientSettings(changed),
  ];
  const refresh = () => void sync?.();
  const interval = setInterval(() => {
    // An edit that couldn't go out doesn't wait for the window.
    const { status: now } = useSpaceEditing.getState();
    if (document.visibilityState === "visible" || now === "unavailable")
      void sync?.({ quiet: true });
  }, REFRESH_MS);
  window.addEventListener("online", refresh, { signal });
  window.addEventListener("focus", refresh, { signal });
  const resume = window.desktopBridge?.onSystemResume?.(refresh);
  stop = () => {
    lifetime.abort();
    clearTimeout(timer);
    clearInterval(interval);
    for (const dispose of unsubscribe) dispose();
    resume?.();
    sync = undefined;
    stop = undefined;
  };
  refresh();
}

/** The desktop app has one page, so no second one can save an older copy. A browser tab can follow. */
export const canEditSpaces = () => isElectron && window.isSecureContext && !!navigator.locks;

export function SpaceEditor() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own the editor's timers and subscriptions for the authenticated app lifetime
  useEffect(() => {
    if (!canEditSpaces()) return;
    restartSpaceEditing();
    return () => stop?.();
  }, []);
  return null;
}
