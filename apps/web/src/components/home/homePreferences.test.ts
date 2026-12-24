import { describe, expect, it, vi } from "vite-plus/test";

import {
  DEFAULT_HOME_SHORTCUT,
  homeStartupAction,
  isAppStartupLocation,
  isHomeShortcut,
  parseHomeShortcut,
} from "./homePreferences";

describe("Open Home on start", () => {
  it("applies when this document loaded at the index route, once", () => {
    // A reload at "/" opens Home wherever that entry sits in history: no history index is read.
    expect(
      isAppStartupLocation({ enabled: true, handled: false, documentStartPathname: "/" }),
    ).toBe(true);
    // The document loaded elsewhere and the user went to "/" later: not startup.
    expect(
      isAppStartupLocation({
        enabled: true,
        handled: false,
        documentStartPathname: "/settings",
      }),
    ).toBe(false);
    expect(
      isAppStartupLocation({ enabled: true, handled: false, documentStartPathname: null }),
    ).toBe(false);
    // Consumed: coming back to "/" in the same document keeps the draft landing.
    expect(isAppStartupLocation({ enabled: true, handled: true, documentStartPathname: "/" })).toBe(
      false,
    );
    expect(
      isAppStartupLocation({ enabled: false, handled: false, documentStartPathname: "/" }),
    ).toBe(false);
  });

  it("keeps the first captured location and consumes the decision once", async () => {
    vi.resetModules();
    const preferences = await import("./homePreferences");
    expect(preferences.readHomeStartup(true)).toBe(false);
    preferences.captureHomeStartupLocation("/");
    // A later capture (HMR re-running bootstrap, say) does not move this document's start.
    preferences.captureHomeStartupLocation("/settings");
    expect(preferences.readHomeStartup(true)).toBe(true);
    preferences.markHomeStartupHandled();
    expect(preferences.readHomeStartup(true)).toBe(false);
  });

  it("never hides the no-projects setup screen", () => {
    expect(homeStartupAction({ startup: true, hasProjects: true, bootstrapped: false })).toBe(
      "home",
    );
    expect(homeStartupAction({ startup: true, hasProjects: false, bootstrapped: false })).toBe(
      "wait",
    );
    expect(homeStartupAction({ startup: true, hasProjects: false, bootstrapped: true })).toBe(
      "landing",
    );
    expect(homeStartupAction({ startup: false, hasProjects: true, bootstrapped: true })).toBe(
      "landing",
    );
  });
});

describe("Home shortcut", () => {
  const press = (key: string, code: string, modifiers: Partial<KeyboardEvent> = {}) => ({
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 0,
    ...modifiers,
  });

  it("matches the keys it was given, as each platform reports them", () => {
    const zero = press(")", "Digit0", { metaKey: true, shiftKey: true });
    expect(isHomeShortcut(zero, DEFAULT_HOME_SHORTCUT, "MacIntel")).toBe(true);
    expect(isHomeShortcut(zero, DEFAULT_HOME_SHORTCUT, "Win32")).toBe(false);
    const h = press("h", "KeyH", { metaKey: true, shiftKey: true });
    expect(isHomeShortcut(h, "mod+shift+h", "MacIntel")).toBe(true);
    expect(isHomeShortcut(h, DEFAULT_HOME_SHORTCUT, "MacIntel")).toBe(false);
    expect(isHomeShortcut({ ...h, isComposing: true }, "mod+shift+h", "MacIntel")).toBe(false);
  });

  it("refuses keys that would swallow typing or editing", () => {
    expect(parseHomeShortcut("h")).toBeNull();
    expect(parseHomeShortcut("shift+h")).toBeNull();
    expect(parseHomeShortcut("alt+h")).toBeNull();
    expect(parseHomeShortcut("mod+c")).toBeNull();
    expect(parseHomeShortcut("mod+shift+z")).toBeNull();
    expect(parseHomeShortcut("mod+shift+c")).not.toBeNull();
    expect(parseHomeShortcut("f6")).not.toBeNull();
  });
});
