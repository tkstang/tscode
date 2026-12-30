import { emptyNeedSnoozes, parseNeedSnoozes } from "@tscode/shared/mobile-spaces/needSnoozes";
import { mergeStoredSnoozes, showFollowedSnoozes, useNeedSnoozes } from "../spaces/needSnoozeStore";
import { readVersion } from "@tscode/shared/mobile-spaces/spaceEditing";
import { fetchDocument } from "@tscode/shared/mobile-spaces/spaceSync";
import { emptyNests, parseThreadNests } from "@tscode/shared/mobile-spaces/threadNests";
// custom: both companion documents merge timestamped choices (tkstang/thread-icons)
import {
  emptyIcons,
  omitKnownPictures,
  parseThreadIcons,
  picturesOf,
  type ThreadIcons,
} from "@tscode/shared/mobile-spaces/threadIcons";
import { mergeStoredIcons, showFollowedIcons, useThreadIcons } from "../../threadIcons/store";
import * as Equal from "effect/Equal";
import { randomUUID } from "~/lib/utils";
import { readEditingRecord, readFollowing } from "../spaces/spaceFollow";
import { documentUrl, putDocument } from "../spaces/spacePublisher.logic";
import { readPublisherProfile } from "../spaces/spacePublisherProfile";
import { mergeStoredNests, showFollowedNests, useThreadNestingStore } from "./threadNestingStore";

let running: Promise<void> | undefined;
export const pendingNestSync = () => running;

export function startNestSync(signal: AbortSignal, following: string | null) {
  let supported: boolean | undefined;
  let snoozesSupported: boolean | undefined;
  let iconsSupported: boolean | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const current = () =>
    !signal.aborted &&
    readFollowing() === following &&
    (following !== null || readEditingRecord()?.on);
  async function pass() {
    const profile = await readPublisherProfile();
    if (!profile || !current()) return;
    const { endpoint, token } = profile;
    const request = (url: string, init: RequestInit) =>
      fetch(url, {
        ...init,
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
    // Old services reject preflight on unknown routes. A damaged /spaces still advertises nests.
    async function probe() {
      const response = await request(endpoint, {
        headers: { Authorization: "Bearer " + token },
        credentials: "omit",
        redirect: "error",
      }).catch(() => null);
      void response?.body?.cancel().catch(() => {});
      if (!response || (!response.ok && response.status !== 404)) return;
      supported = response.headers.get("Spaces-Nests") === "1";
      iconsSupported = response.headers.get("Spaces-Thread-Icons") === "1";
      snoozesSupported = response.headers.get("Spaces-Need-Snoozes") === "1";
      const snoozesLocal = !snoozesSupported;
      if (current() && snoozesLocal !== useNeedSnoozes.getState().localOnly)
        showFollowedSnoozes(null, snoozesLocal);
      const localOnly = !iconsSupported;
      if (current() && localOnly !== useThreadIcons.getState().localOnly)
        showFollowedIcons(null, localOnly);
      if (current() && following && !supported) showFollowedNests(null, true);
    }
    let retryProbe: Promise<void> | undefined;
    if (supported !== true || iconsSupported !== true || snoozesSupported !== true) await probe();
    if (!current()) return;
    async function sync<T extends object>(
      name: "nests" | "thread-icons" | "need-snoozes",
      empty: T,
      parse: (json: unknown) => T | null,
      follow: (doc: T | null) => void,
      merge: (doc: T) => T | null,
      encode: (next: T, shared: T) => string,
      known?: Map<string, string>,
    ) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const read = await fetchDocument(
          known?.size
            ? (url, init) =>
                request(url, {
                  ...init,
                  headers: { ...init.headers, "Spaces-Pictures": [...known.keys()].join(",") },
                })
            : request,
          documentUrl(endpoint, name),
          token,
          signal,
          empty,
        ).catch(() => null);
        if (!current()) return;
        if (
          !read ||
          (typeof read !== "string" && read.missing && !read.headers.has("Spaces-Versions"))
        ) {
          if (name === "nests") supported = undefined;
          else if (name === "need-snoozes") snoozesSupported = undefined;
          else iconsSupported = undefined;
          if (following) await (retryProbe ??= probe());
          return;
        }
        if (typeof read === "string") return;
        const shared = parse(read.json);
        if (!shared) return;
        if (following) {
          follow(read.missing && name !== "need-snoozes" ? null : shared);
          return;
        }
        const record = readEditingRecord();
        const version = readVersion(read.headers);
        if (
          !record?.on ||
          record.endpoint !== endpoint ||
          !read.headers.has("Spaces-Accepted") ||
          read.headers.get("Spaces-Versions") !== "required" ||
          (!version && !read.missing)
        )
          return;
        const next = merge(shared);
        if (!next || Equal.equals(next, shared)) return;
        const body = encode(next, shared);
        // A crash must not replay an older build's unflushed choices as fresh edits.
        await window.desktopBridge?.flushLocalStorage?.().catch(() => undefined);
        if (!current()) return;
        const result = await putDocument({ endpoint, token }, name, body, signal, {
          ...(version ? { "If-Match": '"' + version + '"' } : { "If-None-Match": "*" }),
          "Spaces-Send": record.device + "." + randomUUID(),
        });
        if (!current() || result?.status !== 412) return;
      }
    }
    const known = picturesOf(useThreadIcons.getState().document);
    await Promise.all([
      supported !== false &&
        sync("nests", emptyNests, parseThreadNests, showFollowedNests, mergeStoredNests, (next) =>
          JSON.stringify(next),
        ),
      snoozesSupported &&
        sync(
          "need-snoozes",
          emptyNeedSnoozes,
          parseNeedSnoozes,
          showFollowedSnoozes,
          mergeStoredSnoozes,
          (next) => JSON.stringify(next),
        ),
      iconsSupported &&
        sync<ThreadIcons>(
          "thread-icons",
          emptyIcons,
          (json) => parseThreadIcons(json, known),
          showFollowedIcons,
          mergeStoredIcons,
          (next, shared) =>
            JSON.stringify(omitKnownPictures(next, new Set(picturesOf(shared).keys()))),
          known,
        ),
    ]);
  }

  let waiting = false;
  function refresh() {
    if (waiting || signal.aborted) return;
    waiting = true;
    running = (running ?? Promise.resolve())
      .then(async () => {
        waiting = false;
        if (!signal.aborted) await pass();
      })
      .catch(() => {
        supported = undefined;
      });
  }
  const unsubscribe = following
    ? undefined
    : useThreadNestingStore.subscribe((state, before) => {
        if (state.placed === before.placed && state.detached === before.detached) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 500);
      });
  const unsubscribeIcons = following
    ? undefined
    : useThreadIcons.subscribe((state, before) => {
        if (state.document === before.document) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 500);
      });
  const unsubscribeSnoozes = following
    ? undefined
    : useNeedSnoozes.subscribe((state, before) => {
        if (state.document === before.document) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 500);
      });
  signal.addEventListener("abort", () => {
    unsubscribeSnoozes?.();
    showFollowedSnoozes(null);
    unsubscribeIcons?.();
    showFollowedIcons(null);
    unsubscribe?.();
    clearTimeout(timer);
    if (following) showFollowedNests(null);
  });
  return refresh;
}
