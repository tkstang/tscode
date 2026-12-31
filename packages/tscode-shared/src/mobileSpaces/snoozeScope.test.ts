import { previewThreads } from "@t3tools/client-runtime/thread-row-preview-threads";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { scopeThreads } from "./snoozeScope.ts";

const sample = previewThreads({
  environmentId: EnvironmentId.make("host"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  now: Date.parse("2026-06-02T00:00:00Z"),
  random: null,
})[2]!.thread;

it("leaves a thread that can still be another captain's out of the crew of threads without one", () => {
  const ids = ["tide", "reef", "loose", "below", "mate", "started", "under", "check"];
  const threads = ids.map((id) => ({
    ...sample,
    id: ThreadId.make(id),
    title: id === "tide" || id === "reef" ? `[Capt] ${id}` : id,
    settledOverride: null as (typeof sample)["settledOverride"],
  }));
  // `gone` isn't loaded. An automation such as `check` has no place of its own, only what is above it.
  // A named mate belongs to the crew, whoever started it.
  const parents: Record<string, string | null | undefined> = {
    "host:below": "host:loose",
    "host:mate": undefined,
    "host:started": "host:gone",
    "host:under": "host:started",
    "host:check": "host:under",
    "host:gone": undefined,
  };
  const crew = () => {
    const {
      threads: sure,
      unsure,
      unread,
    } = scopeThreads(
      { kind: "captain", id: "host:tide" },
      {
        threads: () => threads,
        projectGroups: () => [],
        spaces: () => [],
        groupLinks: () => ({}),
        metas: () => null,
        relations: () => ({
          shells: new Map(threads.map((thread) => [`host:${thread.id}`, thread])),
          parentOf: (key) => (key in parents ? parents[key] : null),
          teams: [
            { captain: "host:tide", firstMate: null, mates: ["host:mate"], rest: true },
            { captain: "host:reef", firstMate: null, mates: [] },
          ],
          rest: new Map(
            ["loose", "below", "started", "under", "check"].map(
              (id) => [`host:${id}`, id !== "check"] as const,
            ),
          ),
        }),
      },
    );
    return [sure.map(({ id }) => id), unsure.map(({ id }) => id), [...unread]];
  };
  expect(crew()).toEqual([
    ["tide", "loose", "below", "mate"],
    ["started", "under", "check"],
    ["host:gone"],
  ]);
  parents["host:gone"] = "host:reef";
  expect(crew()).toEqual([["tide", "loose", "below", "mate"], [], []]);
  parents["host:gone"] = null;
  expect(crew()).toEqual([["tide", "loose", "below", "mate", "started", "under", "check"], [], []]);
  // A settled captain's threads come here, whoever started that captain.
  parents["host:gone"] = "host:reef";
  parents["host:reef"] = undefined;
  threads[1]!.settledOverride = "settled";
  expect(crew()).toEqual([["tide", "loose", "below", "mate", "started", "under", "check"], [], []]);
});
