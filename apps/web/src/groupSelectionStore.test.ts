import { expect, it } from "vite-plus/test";

import {
  clearSidebarSelection,
  toggleGroupSelection,
  useGroupSelectionStore,
} from "./groupSelectionStore";
import { useThreadSelectionStore } from "./threadSelectionStore";

it("holds selected threads or selected groups, never both", () => {
  const groups = () => [...useGroupSelectionStore.getState().groups.keys()];
  const threads = () => [...useThreadSelectionStore.getState().selectedThreadKeys];
  useThreadSelectionStore.getState().toggleThread("env:a");
  toggleGroupSelection({ id: "g1", name: "One" });
  toggleGroupSelection({ id: "g2", name: "Two" });
  expect([groups(), threads()]).toEqual([["g1", "g2"], []]);
  toggleGroupSelection({ id: "g1", name: "One" });
  expect(groups()).toEqual(["g2"]);
  useThreadSelectionStore.getState().toggleThread("env:a");
  expect([groups(), threads()]).toEqual([[], ["env:a"]]);
  toggleGroupSelection({ id: "g1", name: "One" });
  clearSidebarSelection();
  expect([groups(), threads()]).toEqual([[], []]);
});
