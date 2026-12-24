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
  it("leaves the user's own layout alone in Normal", () => {
    const layout = resolveSidebarRowLayout({ top: ["title:wrap", "time"], keep: ["middle"] });
    expect(applySidebarCalm(layout, { mode: "normal" })).toBe(layout);
  });

  it.each<SidebarCalmMode>(["calm", "zen"])("draws one line in %s", (mode) => {
    expect(drawn(applySidebarCalm(DEFAULT_SIDEBAR_ROW_LAYOUT, { mode }))).toEqual({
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
      const hidden = applySidebarCalm(layout, { mode }).hidden;
      expect(hidden.map((token) => token.id)).toEqual(
        expect.arrayContaining(["environment", "projectIcon"]),
      );
    }
  });
});

describe("decodeSidebarCalmSettings", () => {
  it.each([
    [null, "normal"],
    ["zen", "normal"],
    // The first build also stored whether to show machine names.
    [{ mode: "zen", machineNames: false }, "zen"],
    [{ mode: "super" }, "normal"],
  ])("reads %j", (stored, mode) => {
    expect(decodeSidebarCalmSettings(stored)).toEqual({ mode });
  });
});
