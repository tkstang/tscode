import { expect, it } from "vite-plus/test";

import { moveIcon, placeIcons, readArrangement, SIDEBAR_ICON_IDS } from "./sidebarIcons.logic";

const [HOME, ...REST] = SIDEBAR_ICON_IDS;

it("keeps a saved order from another version: drops unknown and repeated icons, adds new ones to the bar", () => {
  expect(
    readArrangement({
      // No home, captains or issues yet, and one icon this version no longer has.
      bar: ["settings", "inbox", "removed", "settings", "voice"],
      more: ["wrapped", "metas", "inbox", "usage", "pullRequests"],
    }),
  ).toEqual({
    bar: ["home", "settings", "issues", "inbox", "automations", "captains", "superpins", "voice"],
    more: ["wrapped", "metas", "usage", "pullRequests"],
  });
  expect(readArrangement({ bar: [], more: [] })).toEqual({ bar: SIDEBAR_ICON_IDS, more: [] });
});

it("moves an icon across the line in both directions, also when a side is empty", () => {
  const start = { bar: SIDEBAR_ICON_IDS, more: [] };
  const collapsed = moveIcon(start, "home", "more-divider");
  expect(collapsed).toEqual({ bar: REST, more: [HOME] });
  expect(moveIcon(collapsed, "home", "inbox")).toEqual(start);
  expect(moveIcon({ bar: [], more: SIDEBAR_ICON_IDS }, "usage", "more-divider").bar).toEqual([
    "usage",
  ]);
});

it("puts what doesn't fit the narrowest bar first in More", () => {
  const all = new Set(SIDEBAR_ICON_IDS);
  const oneInMore = readArrangement({ bar: SIDEBAR_ICON_IDS.slice(0, -1), more: ["wrapped"] });
  expect(placeIcons(oneInMore, all, false)).toEqual(oneInMore);
  expect(placeIcons(oneInMore, all, true)).toEqual({
    bar: SIDEBAR_ICON_IDS.slice(0, 7),
    more: ["settings", "pullRequests", "issues", "usage", "wrapped"],
  });
  // Nothing in More is there now, so its button only comes when the bar overflows.
  const captainsOnly = readArrangement({
    bar: SIDEBAR_ICON_IDS.filter((id) => id !== "captains"),
    more: ["captains"],
  });
  all.delete("captains");
  expect(placeIcons(captainsOnly, all, false).more).toEqual([]);
  expect(placeIcons(captainsOnly, all, true).more).toEqual([
    "pullRequests",
    "issues",
    "usage",
    "wrapped",
  ]);
});
