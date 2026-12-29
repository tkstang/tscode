import { afterEach, expect, it, vi } from "vite-plus/test";

import { createMemoryStorage } from "~/lib/storage";
import { setOuterGroup, storedGroupLinks, useGroupNestingStore } from "./groupNestingStore";

afterEach(() => {
  vi.unstubAllGlobals();
  useGroupNestingStore.setState({ links: {} });
});

it("offers no links to publish when the saved ones are lost, only when the last was taken out", () => {
  const localStorage = createMemoryStorage();
  vi.stubGlobal("window", { localStorage });
  expect(storedGroupLinks()).toBeNull();
  setOuterGroup("models", "tools");
  expect(storedGroupLinks()).toEqual({ models: "tools" });
  // A reload after storage was cleared.
  localStorage.removeItem("t3code:custom:group-nesting:v1");
  useGroupNestingStore.setState({ links: {} });
  expect(storedGroupLinks()).toBeNull();
  setOuterGroup("models", null);
  expect(storedGroupLinks()).toEqual({});
});

it("says when an undo no longer fits, instead of failing silently", () => {
  vi.stubGlobal("window", { localStorage: createMemoryStorage() });
  const links = Object.fromEntries(Array.from({ length: 200 }, (_, n) => [`inner${n}`, "tools"]));
  useGroupNestingStore.setState({ links });
  const undo = setOuterGroup("inner0", null)!;
  const undoLater = setOuterGroup("later", "tools")!;
  expect(undo()).toBe(false);
  expect(undoLater()).toBe(true);
  expect(undo()).toBe(true);
  expect(useGroupNestingStore.getState().links.inner0).toBe("tools");
});
