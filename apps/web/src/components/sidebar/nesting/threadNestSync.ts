import { readVersion } from "@tscode/shared/mobile-spaces/spaceEditing";
import { fetchDocument } from "@tscode/shared/mobile-spaces/spaceSync";
import { emptyNests, parseThreadNests } from "@tscode/shared/mobile-spaces/threadNests";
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
      if (current() && following && !supported) showFollowedNests(null, true);
    }
    if (supported !== true) await probe();
    if (supported === false || !current()) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const read = await fetchDocument(
        request,
        documentUrl(endpoint, "nests"),
        token,
        signal,
        emptyNests,
      ).catch(() => null);
      if (!current()) return;
      if (!read) {
        supported = undefined;
        if (following) await probe();
        return;
      }
      if (typeof read === "string") return;
      const shared = parseThreadNests(read.json);
      if (!shared) return;
      if (following) {
        showFollowedNests(read.missing ? null : shared);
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
      const next = mergeStoredNests(shared);
      if (!next || Equal.equals(next, shared)) return;
      const body = JSON.stringify(next);
      // A crash must not replay an older build's unflushed choices as fresh edits.
      await window.desktopBridge?.flushLocalStorage?.().catch(() => undefined);
      if (!current()) return;
      const result = await putDocument(profile, "nests", body, signal, {
        ...(version ? { "If-Match": '"' + version + '"' } : { "If-None-Match": "*" }),
        "Spaces-Send": record.device + "." + randomUUID(),
      });
      if (!current() || result?.status !== 412) return;
    }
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
  signal.addEventListener("abort", () => {
    unsubscribe?.();
    clearTimeout(timer);
    if (following) showFollowedNests(null);
  });
  return refresh;
}
