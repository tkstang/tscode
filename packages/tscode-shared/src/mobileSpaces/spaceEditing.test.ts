import { expect, it } from "vite-plus/test";

import {
  describeDifference,
  nextStep,
  parseEditingRecord,
  settleSend,
  type DocumentStep,
} from "./spaceEditing.ts";
import type { SpaceSnapshot } from "./snapshot.ts";
import type { SuperpinsDocument } from "./superpins.ts";

const pins = (...threadKeys: string[]): SuperpinsDocument => ({ version: 1, threadKeys });

it.each<[string, SuperpinsDocument | "unused", string | null, string | null, DocumentStep]>([
  ["nothing changed", pins("m:a"), "m:a", "m:a", "nothing"],
  ["edited here only", pins("m:b"), "m:a", "m:a", "send"],
  ["edited there only", pins("m:a"), "m:a", "m:b", "take"],
  ["edited apart", pins("m:b"), "m:a", "m:c", "clash"],
  ["the same edit on both", pins("m:b"), "m:a", "m:b", "nothing"],
  ["emptied here", pins(), "m:a", "m:a", "send"],
  ["not known what was shared", pins("m:a"), null, "m:b", "clash"],
  ["not known, but equal", pins("m:a"), null, "m:a", "nothing"],
  ["a device that never had any", "unused", null, "m:a", "take"],
  ["emptied here before it joined", pins(), null, "m:a", "clash"],
  ["the first copy of all", pins("m:a"), null, null, "send"],
  ["never used anywhere", "unused", null, null, "nothing"],
])("%s", (_name, own, shared, now, step) => {
  expect(
    nextStep({ own, shared: shared ? pins(shared) : undefined, now: now ? pins(now) : undefined }),
  ).toBe(step);
});

it("believes only the service's list that a send without an answer arrived", () => {
  const sent = { id: "s1", version: "1" };
  expect(settleSend(sent, "me", { version: "5", accepted: ["other.s9", "me.s1"] })).toBe("arrived");
  expect(settleSend(sent, "me", { version: "1", accepted: ["me.s0", "other.s1"] })).toBe("again");
  expect(settleSend(sent, "me", { version: "2", accepted: ["me.s0", "other.s1"] })).toBe("unknown");
  const first = { id: "s1", version: null };
  expect(settleSend(first, "me", { version: null, accepted: [""] })).toBe("again");
});

it("reads its record as a whole or not at all", () => {
  const takeover = {
    documents: { superpins: pins("m:b") },
    restore: false,
    own: { temporary: [], selection: null },
  };
  const record = {
    device: "me",
    on: true,
    endpoint: "https://sync.example/spaces",
    shared: { superpins: pins("m:a") },
    grouping: null,
    sent: { document: "groups", version: null, id: "s1", content: { version: 1, outer: {} } },
    takeover,
    putAside: null,
  };
  expect(parseEditingRecord(JSON.parse(JSON.stringify(record)))).toEqual(record);
  for (const damage of [
    { shared: { superpins: { version: 1 } } },
    { shared: { other: pins() } },
    { sent: { ...record.sent, document: "spaces" } },
    { sent: undefined },
    { grouping: undefined },
    { takeover: { ...takeover, own: null } },
  ]) {
    expect(parseEditingRecord({ ...record, ...damage })).toBeNull();
  }
});

it("names what differs", () => {
  const space = (id: string, name: string) => ({ id, name, projectKeys: [] });
  const mine: SpaceSnapshot = {
    version: 1,
    spaces: [space("a", "Studio"), space("b", "Garden"), space("c", "Kitchen")],
    hiddenRules: [],
    hiddenProjectKeys: [],
    hiddenThreadKeys: [],
    automationsSpaceEnabled: true,
    projectGrouping: "separate",
    projectGroupingOverrides: {},
  };
  const differ = (theirs: Partial<SpaceSnapshot>) =>
    describeDifference(
      { spaces: mine, superpins: pins("m:a") },
      { spaces: { ...mine, ...theirs }, superpins: pins() },
    );
  const renamed = differ({ spaces: [space("a", "Atelier"), space("c", "Kitchen")] });
  for (const name of ["Studio", "Garden", "superpins"]) expect(renamed).toContain(name);
  expect(renamed).not.toContain("Kitchen");
  expect(renamed).not.toContain("order");
  expect(differ({ spaces: mine.spaces.toReversed() })).toBe(
    "Different: the order of Spaces and superpins.",
  );
  expect(differ({ hiddenThreadKeys: ["m:t"] })).toContain("hidden items");
  expect(differ({ automationsSpaceEnabled: false })).toContain("the Automations Space");
});
