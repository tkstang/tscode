import { expect, it } from "vite-plus/test";
import {
  clearDeletedNests,
  emptyNests,
  fitThreadNests,
  mergeThreadNests as merge,
  withThreadNest,
  type ThreadNestsDocument,
} from "./threadNests.ts";

it("merges in any order and any number of times, even when stamps tie", () => {
  let seed = 423;
  const sample = (size: number) => (seed = (seed * 16807) % 2147483647) % size;
  const random = (): ThreadNestsDocument => ({
    version: 1,
    entries: Object.fromEntries(
      Array.from({ length: 8 }, () => [
        "e:" + sample(5),
        {
          choice: ["detached", "cleared", "e:parent"][sample(3)]!,
          at: sample(3),
          by: "d" + sample(2),
        },
      ]),
    ),
  });
  for (let i = 0; i < 100; i++) {
    const a = random(),
      b = random(),
      c = random();
    expect(merge(a, b)).toEqual(merge(b, a));
    expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c)));
    expect(merge(a, a)).toEqual(a);
  }
});

it("an observed choice loses to the next edit even with a slow clock, including confirmed deletions", () => {
  const old = withThreadNest(emptyNests, "e:x", "detached", { now: 100, by: "b" });
  const slow = { now: 5, by: "a" };
  const moved = withThreadNest(old, "e:x", "other:y", slow);
  expect(merge(moved, old).entries["e:x"]).toEqual({ at: 101, by: "a", choice: "other:y" });
  expect(clearDeletedNests(moved, () => false, slow)).toEqual(moved);
  const gone = clearDeletedNests(moved, (k) => k === "other:y", slow);
  expect(merge(gone, moved).entries["e:x"]).toEqual({ at: 102, by: "a", choice: "cleared" });
});

it("only makes room by forgetting the oldest clears", () => {
  const full: ThreadNestsDocument = {
    version: 1,
    entries: Object.fromEntries(
      Array.from({ length: 2000 }, (_, i) => ["e:" + i, { choice: "detached", by: "a", at: i }]),
    ),
  };
  const edit = { now: 10, by: "a" };
  const extra = withThreadNest(full, "e:extra", "detached", edit);
  expect(fitThreadNests(extra)).toBeNull();
  const room = withThreadNest(
    withThreadNest(extra, "e:50", "cleared", edit),
    "e:10",
    "cleared",
    edit,
  );
  const fit = fitThreadNests(room)!;
  expect(Object.keys(fit.entries)).toHaveLength(2000);
  expect(fit.entries["e:10"]).toBeUndefined();
  expect(fit.entries["e:50"]?.choice).toBe("cleared");
});
