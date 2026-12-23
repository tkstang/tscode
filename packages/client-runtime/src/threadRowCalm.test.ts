import { describe, expect, it } from "vite-plus/test";

import {
  applySidebarCalm,
  decodeSidebarCalmSettings,
  type SidebarCalmMode,
} from "./threadRowCalm.ts";
import {
  DEFAULT_SIDEBAR_ROW_LAYOUT,
  resolveSidebarRowLayout,
  storedSidebarRowLayout,
} from "./threadRowLayout.ts";

const drawn = (layout: ReturnType<typeof applySidebarCalm>) => {
  const { top, middle, bottom } = storedSidebarRowLayout(layout);
  return { top, middle, bottom };
};

describe("applySidebarCalm", () => {
  it("leaves the user's own layout alone in Normal with machine names on", () => {
    const layout = resolveSidebarRowLayout({ top: ["title:wrap", "time"], keep: ["middle"] });
    expect(applySidebarCalm(layout, { mode: "normal", machineNames: true })).toBe(layout);
  });

  it("shows machines as icons in Normal without moving anything", () => {
    const layout = resolveSidebarRowLayout({
      top: ["title:wrap", "time"],
      bottom: ["environment:wide", "spacer", "pullRequest"],
    });
    const next = applySidebarCalm(layout, { mode: "normal", machineNames: false });
    expect(next.bottom[0]).toMatchObject({ id: "environment", form: "compact" });
    expect({ ...next, bottom: next.bottom.slice(1) }).toEqual({
      ...layout,
      bottom: layout.bottom.slice(1),
    });
  });

  it.each<SidebarCalmMode>(["calm", "zen"])("draws one line in %s", (mode) => {
    expect(
      drawn(applySidebarCalm(DEFAULT_SIDEBAR_ROW_LAYOUT, { mode, machineNames: true })),
    ).toEqual({
      top: ["projectIcon", "title:truncate", "environment:compact"],
      middle: [],
      bottom: [],
    });
  });

  it("keeps hidden items hidden in every mode", () => {
    const layout = resolveSidebarRowLayout({
      top: ["title", "time"],
      hidden: ["environment:wide", "projectIcon"],
    });
    for (const mode of ["normal", "calm", "zen"] as const) {
      const hidden = applySidebarCalm(layout, { mode, machineNames: false }).hidden;
      expect(hidden.map((token) => token.id)).toEqual(
        expect.arrayContaining(["environment", "projectIcon"]),
      );
    }
  });
});

describe("decodeSidebarCalmSettings", () => {
  it.each([
    [null, "normal", true],
    ["zen", "normal", true],
    [{ mode: "zen", machineNames: false, later: 1 }, "zen", false],
    [{ mode: "super", machineNames: false }, "normal", false],
    [{ mode: "calm", machineNames: "no" }, "calm", true],
  ])("reads %j", (stored, mode, machineNames) => {
    expect(decodeSidebarCalmSettings(stored)).toEqual({ mode, machineNames });
  });
});
