/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { describeDifference, type SpaceContents } from "@tscode/shared/mobile-spaces/spaceEditing";
import * as Equal from "effect/Equal";

import { ensureClientSettingsHydrated, getClientSettings } from "~/hooks/useSettings";
import { randomUUID } from "~/lib/utils";
import { useGroupNestingStore } from "../nesting/groupNestingStore";
import { useSuperpins } from "../superpin/superpinStore";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";
import {
  asReadBack,
  closed,
  endEditing,
  groupingIn,
  groupingOf,
  leftToDo,
  replaceSpaceToken,
  restartSpaceEditing,
  spaceEditingMessages,
  useSpaceEditing,
  type SpaceEditingStatus,
} from "./spaceEditor";
import {
  FOLLOW_SPACES_STORAGE_KEY,
  followMessages,
  readEditing,
  readFollowing,
  type FollowStatus,
} from "./spaceFollow";
import { restartFollowing } from "./spaceFollower";
import { fetchPublishedSpaces, type PublishedSpaces } from "./spaceFollower.logic";
import { parseService, type SpaceService } from "./spacePublisher.logic";
import {
  forgetPublisherProfile,
  readPublisherProfile,
  savePublisherProfile,
  SPACES_LOCK,
} from "./spacePublisherProfile";

/** This Mac's own copy, and the shared one that following would put in its place for good. */
export interface Replacement {
  readonly mine: SpaceContents;
  readonly theirs: SpaceContents;
}

/**
 * Null when nothing gets lost. What isn't on the service yet counts as empty: it goes away here as soon
 * as another Mac shares the first one.
 */
function replacedBy({ snapshot, links, superpins }: PublishedSpaces): Replacement | null {
  const {
    spaces,
    removedLast,
    hiddenRules,
    hiddenProjectKeys,
    hiddenThreadKeys,
    automationsSpaceEnabled,
  } = useSidebarSpacesStore.getState();
  const outer = useGroupNestingStore.getState().links;
  const threadKeys = useSuperpins.getState().keys;
  const permanent = spaces.filter((space) => !space.temporary);
  const own = [permanent, hiddenRules, hiddenProjectKeys, hiddenThreadKeys, threadKeys];
  const none = own.every((list) => list.length === 0) && Object.keys(outer).length === 0;
  if (none && !removedLast) return null;
  const mine: SpaceContents = {
    spaces: asReadBack({
      version: 1,
      spaces: permanent,
      hiddenRules,
      hiddenProjectKeys,
      hiddenThreadKeys,
      automationsSpaceEnabled,
      ...groupingOf(getClientSettings()),
    }),
    groups: { version: 1, outer },
    superpins: { version: 1, threadKeys },
  };
  const theirs: SpaceContents = {
    spaces: asReadBack(snapshot),
    groups: links ?? { version: 1, outer: {} },
    superpins: superpins ?? { version: 1, threadKeys: [] },
  };
  return Equal.equals(mine, theirs) ? null : { mine, theirs };
}

export function describeReplacement({ mine, theirs }: Replacement) {
  const grouping = groupingIn(mine.spaces);
  const regrouped = !Equal.equals(grouping, groupingIn(theirs.spaces));
  const onlyThat = Equal.equals(mine, { ...theirs, spaces: { ...theirs.spaces, ...grouping } });
  return {
    title: "Replace this Mac’s Spaces with the shared ones?",
    text: [
      onlyThat ? "" : describeDifference(mine, theirs),
      regrouped ? `Project grouping is different${onlyThat ? "" : " too"}.` : "",
      "Following replaces this Mac’s copy. What you changed only here is gone then.",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/**
 * Follows the shared Spaces, with the saved token unless one is entered. Returns why it didn't, what he
 * has to agree to first, or null. Until it worked, everything stays as it was.
 */
export async function followSpaces(
  entered?: SpaceService,
  agreed?: Replacement,
): Promise<FollowStatus | Replacement | null> {
  const change = async (): Promise<FollowStatus | Replacement | null> => {
    if (readFollowing() !== null) return null;
    await ensureClientSettingsHydrated();
    const service = entered ? parseService(entered) : await readPublisherProfile();
    if (!service) return "invalid";
    const published = await fetchPublishedSpaces(service, new AbortController().signal);
    if (typeof published === "string") return published;
    const editing = readEditing();
    // While editing, all that isn't shared yet is left to do.
    const inTheWay = () => {
      if (editing) return leftToDo();
      const replaced = replacedBy(published);
      return replaced && !Equal.equals(replaced, agreed) ? replaced : null;
    };
    if (entered && inTheWay() === null) {
      await savePublisherProfile(service.endpoint, service.token);
    }
    // Nothing waits between looking at this Mac's own Spaces and following.
    const stops = inTheWay();
    if (typeof stops === "string") useSpaceEditing.setState({ left: stops });
    if (stops !== null) return typeof stops === "string" ? null : stops;
    window.localStorage.setItem(FOLLOW_SPACES_STORAGE_KEY, randomUUID());
    if (editing) {
      // Until this is saved, editing wins.
      endEditing(true);
      restartSpaceEditing();
    }
    restartFollowing();
    return null;
  };
  return navigator.locks.request(SPACES_LOCK, () => closed(change)).catch(() => "storage" as const);
}

/** Why editing or its token didn't change. What is said while editing would be untrue here. */
export function describeFailure(failed: SpaceEditingStatus) {
  if (failed === "storage") return "This Mac can’t save what it needs for sharing.";
  return failed === "unavailable" || failed === "rejected"
    ? followMessages[failed]
    : spaceEditingMessages[failed];
}

/** Saves another token once the service took it. Returns why it didn't, or null. */
export async function changeSpaceToken(entered: SpaceService): Promise<string | null> {
  if (readEditing()) {
    const failed = await replaceSpaceToken(entered.token);
    return failed && describeFailure(failed);
  }
  const failed = await navigator.locks
    .request(SPACES_LOCK, async () => {
      const service = parseService(entered);
      if (!service) return "invalid";
      const read = await fetchPublishedSpaces(service, new AbortController().signal);
      if (typeof read === "string" && read !== "empty") return read;
      await savePublisherProfile(service.endpoint, service.token);
      return null;
    })
    .catch(() => "storage" as const);
  if (!failed) restartFollowing();
  return failed && followMessages[failed];
}

/** Turns sharing off first. Returns why the token is still there, or null. */
export async function forgetSpaceToken(): Promise<string | null> {
  // All of it alone, or a switch in between could turn editing on for a token that is gone.
  const left = await navigator.locks
    .request(SPACES_LOCK, async () => {
      await ensureClientSettingsHydrated();
      const left = readEditing() ? leftToDo() : null;
      if (left !== null) return left;
      if (readEditing()) endEditing();
      else window.localStorage.removeItem(FOLLOW_SPACES_STORAGE_KEY);
      await forgetPublisherProfile();
      return null;
    })
    .catch(() => spaceEditingMessages.storage);
  if (readEditing()) {
    useSpaceEditing.setState({ left });
    return null;
  }
  restartSpaceEditing();
  restartFollowing();
  return left && "Off, but the token couldn’t be removed from this Mac. Try again.";
}
