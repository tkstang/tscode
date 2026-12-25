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
